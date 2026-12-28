#define _POSIX_C_SOURCE 200809L

#include "blood_azure_curl.h"

#include <curl/curl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define BLOOD_AZURE_MAX_HEADER_BYTES (256u * 1024u)
#define BLOOD_AZURE_ERR_BUF_CAP 256u

typedef struct {
    uint8_t *data;
    size_t len;
    size_t cap;
    uint64_t limit;
    int exceeded;
    int oom;
} byte_buf_t;

typedef struct {
    int32_t err_code;
    uint16_t status;
    char err_msg[BLOOD_AZURE_ERR_BUF_CAP];
    byte_buf_t headers;
    byte_buf_t body;
} blood_azure_response_t;

static pthread_once_t g_curl_init_once = PTHREAD_ONCE_INIT;
static CURLcode g_curl_init_result = CURLE_OK;

static void init_curl_global(void) {
    g_curl_init_result = curl_global_init(CURL_GLOBAL_DEFAULT);
}

static void buf_free(byte_buf_t *b) {
    free(b->data);
    b->data = NULL;
    b->len = 0;
    b->cap = 0;
}

static int buf_reserve(byte_buf_t *b, size_t add) {
    if (add > SIZE_MAX - b->len) {
        b->exceeded = 1;
        return 0;
    }
    size_t needed = b->len + add;
    if ((uint64_t)needed > b->limit) {
        b->exceeded = 1;
        return 0;
    }
    if (needed <= b->cap) {
        return 1;
    }
    size_t new_cap = b->cap == 0 ? 1024u : b->cap;
    while (new_cap < needed) {
        if (new_cap > SIZE_MAX / 2u) {
            new_cap = needed;
            break;
        }
        new_cap *= 2u;
    }
    if ((uint64_t)new_cap > b->limit) {
        new_cap = (size_t)b->limit;
    }
    uint8_t *p = (uint8_t *)realloc(b->data, new_cap);
    if (!p) {
        b->oom = 1;
        return 0;
    }
    b->data = p;
    b->cap = new_cap;
    return 1;
}

static int buf_append(byte_buf_t *b, const uint8_t *src, size_t n) {
    if (n == 0) {
        return 1;
    }
    if (!buf_reserve(b, n)) {
        return 0;
    }
    memcpy(b->data + b->len, src, n);
    b->len += n;
    return 1;
}

static int buf_append_u32_le(byte_buf_t *b, uint32_t v) {
    uint8_t le[4];
    le[0] = (uint8_t)(v & 0xFFu);
    le[1] = (uint8_t)((v >> 8) & 0xFFu);
    le[2] = (uint8_t)((v >> 16) & 0xFFu);
    le[3] = (uint8_t)((v >> 24) & 0xFFu);
    return buf_append(b, le, 4u);
}

static uint32_t read_u32_le(const uint8_t *p) {
    return (uint32_t)p[0]
        | ((uint32_t)p[1] << 8)
        | ((uint32_t)p[2] << 16)
        | ((uint32_t)p[3] << 24);
}

static int has_nul(const uint8_t *s, size_t n) {
    return n > 0 && memchr(s, 0, n) != NULL;
}

static int has_ctl_header(const uint8_t *s, size_t n) {
    for (size_t i = 0; i < n; i++) {
        if (s[i] == 0 || s[i] == '\r' || s[i] == '\n') {
            return 1;
        }
    }
    return 0;
}

static int ascii_eq_ci(const uint8_t *a, size_t a_len, const char *b) {
    size_t b_len = strlen(b);
    if (a_len != b_len) {
        return 0;
    }
    for (size_t i = 0; i < a_len; i++) {
        uint8_t ca = a[i];
        uint8_t cb = (uint8_t)b[i];
        if (ca >= 'A' && ca <= 'Z') ca = (uint8_t)(ca + 32);
        if (cb >= 'A' && cb <= 'Z') cb = (uint8_t)(cb + 32);
        if (ca != cb) return 0;
    }
    return 1;
}

static void set_err(blood_azure_response_t *res, int32_t code, const char *msg) {
    res->err_code = code;
    if (msg && msg[0] != '\0') {
        snprintf(res->err_msg, sizeof(res->err_msg), "%s", msg);
    } else {
        res->err_msg[0] = '\0';
    }
}

static size_t write_body_cb(char *ptr, size_t size, size_t nmemb, void *userdata) {
    blood_azure_response_t *res = (blood_azure_response_t *)userdata;
    if (size != 0 && nmemb > SIZE_MAX / size) {
        res->body.exceeded = 1;
        return 0;
    }
    size_t total = size * nmemb;
    if (!buf_append(&res->body, (const uint8_t *)ptr, total)) {
        return 0;
    }
    return total;
}

static size_t write_header_cb(char *buffer, size_t size, size_t nitems, void *userdata) {
    blood_azure_response_t *res = (blood_azure_response_t *)userdata;
    if (size != 0 && nitems > SIZE_MAX / size) {
        res->headers.exceeded = 1;
        return 0;
    }
    size_t total = size * nitems;
    const uint8_t *line = (const uint8_t *)buffer;

    /* Trim trailing CR/LF */
    size_t len = total;
    while (len > 0 && (line[len - 1] == '\r' || line[len - 1] == '\n')) {
        len--;
    }
    if (len == 0) {
        return total;
    }

    /* Reset accumulated headers on a new HTTP status line (e.g. after 100 Continue). */
    if (len >= 5 && memcmp(line, "HTTP/", 5) == 0) {
        res->headers.len = 0;
        return total;
    }

    const uint8_t *colon = (const uint8_t *)memchr(line, ':', len);
    if (!colon || colon == line) {
        return total;
    }

    size_t name_len = (size_t)(colon - line);
    const uint8_t *val = colon + 1;
    size_t val_len = len - name_len - 1;

    /* Trim leading/trailing OWS (space / tab) on value. */
    while (val_len > 0 && (*val == ' ' || *val == '\t')) {
        val++;
        val_len--;
    }
    while (val_len > 0 && (val[val_len - 1] == ' ' || val[val_len - 1] == '\t')) {
        val_len--;
    }

    if (name_len > UINT32_MAX || val_len > UINT32_MAX) {
        res->headers.exceeded = 1;
        return 0;
    }
    if (!buf_append_u32_le(&res->headers, (uint32_t)name_len)
        || !buf_append(&res->headers, line, name_len)
        || !buf_append_u32_le(&res->headers, (uint32_t)val_len)
        || !buf_append(&res->headers, val, val_len)) {
        return 0;
    }
    return total;
}

static int32_t map_curl_error(CURLcode rc, const blood_azure_response_t *res) {
    if (res->body.oom || res->headers.oom) {
        return BLOOD_AZURE_ERR_OOM;
    }
    if (res->body.exceeded || res->headers.exceeded) {
        return BLOOD_AZURE_ERR_TOO_LARGE;
    }
    switch (rc) {
        case CURLE_OK:
            return BLOOD_AZURE_OK;
        case CURLE_OPERATION_TIMEDOUT:
            return BLOOD_AZURE_ERR_TIMEOUT;
        case CURLE_COULDNT_RESOLVE_HOST:
        case CURLE_COULDNT_RESOLVE_PROXY:
        case CURLE_COULDNT_CONNECT:
            return BLOOD_AZURE_ERR_CONNECT;
        case CURLE_PEER_FAILED_VERIFICATION:
        case CURLE_SSL_CONNECT_ERROR:
        case CURLE_SSL_CERTPROBLEM:
        case CURLE_SSL_CIPHER:
        case CURLE_SSL_CACERT_BADFILE:
        case CURLE_SSL_ISSUER_ERROR:
            return BLOOD_AZURE_ERR_TLS;
        case CURLE_URL_MALFORMAT:
        case CURLE_UNSUPPORTED_PROTOCOL:
            return BLOOD_AZURE_ERR_INVALID;
        case CURLE_OUT_OF_MEMORY:
            return BLOOD_AZURE_ERR_OOM;
        default:
            return BLOOD_AZURE_ERR_IO;
    }
}

uint64_t blood_azure_http_send(
    const uint8_t *method,
    size_t method_len,
    const uint8_t *url,
    size_t url_len,
    const uint8_t *headers,
    size_t headers_len,
    const uint8_t *body,
    size_t body_len,
    const uint8_t *ca_bundle,
    size_t ca_bundle_len,
    uint32_t connect_timeout_ms,
    uint32_t total_timeout_ms,
    uint64_t max_response_bytes,
    uint32_t verify_tls)
{
    blood_azure_response_t *res = (blood_azure_response_t *)calloc(1u, sizeof(blood_azure_response_t));
    if (!res) {
        return 0;
    }
    res->headers.limit = BLOOD_AZURE_MAX_HEADER_BYTES;
    res->body.limit = max_response_bytes;

    pthread_once(&g_curl_init_once, init_curl_global);
    if (g_curl_init_result != CURLE_OK) {
        set_err(res, BLOOD_AZURE_ERR_IO, "libcurl global initialization failed");
        return (uint64_t)(uintptr_t)res;
    }

    if (!method || method_len == 0 || method_len > 32 || has_ctl_header(method, method_len)) {
        set_err(res, BLOOD_AZURE_ERR_INVALID, "invalid HTTP method");
        return (uint64_t)(uintptr_t)res;
    }
    if (!url || url_len == 0 || has_nul(url, url_len)) {
        set_err(res, BLOOD_AZURE_ERR_INVALID, "invalid request URL");
        return (uint64_t)(uintptr_t)res;
    }
    if (headers_len > 0 && !headers) {
        set_err(res, BLOOD_AZURE_ERR_INVALID, "null headers pointer with non-zero length");
        return (uint64_t)(uintptr_t)res;
    }
    if (body_len > 0 && !body) {
        set_err(res, BLOOD_AZURE_ERR_INVALID, "null body pointer with non-zero length");
        return (uint64_t)(uintptr_t)res;
    }
    if (ca_bundle_len > 0 && (!ca_bundle || has_nul(ca_bundle, ca_bundle_len))) {
        set_err(res, BLOOD_AZURE_ERR_INVALID, "invalid CA bundle path");
        return (uint64_t)(uintptr_t)res;
    }

    char method_cstr[33];
    memcpy(method_cstr, method, method_len);
    method_cstr[method_len] = '\0';

    char *url_cstr = (char *)malloc(url_len + 1u);
    if (!url_cstr) {
        set_err(res, BLOOD_AZURE_ERR_OOM, "out of memory allocating URL");
        return (uint64_t)(uintptr_t)res;
    }
    memcpy(url_cstr, url, url_len);
    url_cstr[url_len] = '\0';

    CURL *curl = curl_easy_init();
    if (!curl) {
        free(url_cstr);
        set_err(res, BLOOD_AZURE_ERR_OOM, "curl_easy_init failed");
        return (uint64_t)(uintptr_t)res;
    }

    struct curl_slist *hdr_list = NULL;
    char *ca_cstr = NULL;
    int has_expect_header = 0;

    /* Decode length-prefixed request headers and reject CR/LF/NUL injection. */
    size_t off = 0;
    while (off < headers_len) {
        if (headers_len - off < 4u) {
            set_err(res, BLOOD_AZURE_ERR_INVALID, "truncated header name length");
            goto cleanup;
        }
        uint32_t name_len = read_u32_le(headers + off);
        off += 4u;
        if (name_len == 0 || headers_len - off < (size_t)name_len) {
            set_err(res, BLOOD_AZURE_ERR_INVALID, "invalid or truncated header name");
            goto cleanup;
        }
        const uint8_t *name_ptr = headers + off;
        off += (size_t)name_len;

        if (headers_len - off < 4u) {
            set_err(res, BLOOD_AZURE_ERR_INVALID, "truncated header value length");
            goto cleanup;
        }
        uint32_t val_len = read_u32_le(headers + off);
        off += 4u;
        if (headers_len - off < (size_t)val_len) {
            set_err(res, BLOOD_AZURE_ERR_INVALID, "truncated header value");
            goto cleanup;
        }
        const uint8_t *val_ptr = headers + off;
        off += (size_t)val_len;

        if (has_ctl_header(name_ptr, name_len) || has_ctl_header(val_ptr, val_len)) {
            set_err(res, BLOOD_AZURE_ERR_INVALID, "header contains CR, LF, or NUL");
            goto cleanup;
        }
        if (ascii_eq_ci(name_ptr, name_len, "expect")) {
            has_expect_header = 1;
        }

        size_t line_len = (size_t)name_len + (val_len > 0 ? 2u + (size_t)val_len : 1u);
        char *line = (char *)malloc(line_len + 1u);
        if (!line) {
            set_err(res, BLOOD_AZURE_ERR_OOM, "out of memory formatting header");
            goto cleanup;
        }
        memcpy(line, name_ptr, name_len);
        if (val_len > 0) {
            line[name_len] = ':';
            line[name_len + 1u] = ' ';
            memcpy(line + name_len + 2u, val_ptr, val_len);
        } else {
            /* libcurl convention: "Name;" sends an empty header instead of suppressing it. */
            line[name_len] = ';';
        }
        line[line_len] = '\0';

        struct curl_slist *next = curl_slist_append(hdr_list, line);
        free(line);
        if (!next) {
            set_err(res, BLOOD_AZURE_ERR_OOM, "curl_slist_append failed");
            goto cleanup;
        }
        hdr_list = next;
    }

    if (!has_expect_header) {
        struct curl_slist *next = curl_slist_append(hdr_list, "Expect:");
        if (!next) {
            set_err(res, BLOOD_AZURE_ERR_OOM, "curl_slist_append failed");
            goto cleanup;
        }
        hdr_list = next;
    }

    char curl_err[CURL_ERROR_SIZE];
    curl_err[0] = '\0';

    curl_easy_setopt(curl, CURLOPT_URL, url_cstr);
    curl_easy_setopt(curl, CURLOPT_ERRORBUFFER, curl_err);
    curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 0L);

#if defined(LIBCURL_VERSION_NUM) && LIBCURL_VERSION_NUM >= 0x075500
    curl_easy_setopt(curl, CURLOPT_PROTOCOLS_STR, "http,https");
#else
    curl_easy_setopt(curl, CURLOPT_PROTOCOLS, (long)(CURLPROTO_HTTP | CURLPROTO_HTTPS));
#endif

    if (verify_tls != 0u) {
        curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 1L);
        curl_easy_setopt(curl, CURLOPT_SSL_VERIFYHOST, 2L);
        if (ca_bundle_len > 0) {
            ca_cstr = (char *)malloc(ca_bundle_len + 1u);
            if (!ca_cstr) {
                set_err(res, BLOOD_AZURE_ERR_OOM, "out of memory allocating CA bundle path");
                goto cleanup;
            }
            memcpy(ca_cstr, ca_bundle, ca_bundle_len);
            ca_cstr[ca_bundle_len] = '\0';
            curl_easy_setopt(curl, CURLOPT_CAINFO, ca_cstr);
        }
    } else {
        curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 0L);
        curl_easy_setopt(curl, CURLOPT_SSL_VERIFYHOST, 0L);
    }

    if (connect_timeout_ms > 0u) {
        curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT_MS, (long)connect_timeout_ms);
    }
    if (total_timeout_ms > 0u) {
        curl_easy_setopt(curl, CURLOPT_TIMEOUT_MS, (long)total_timeout_ms);
    }

    if (hdr_list) {
        curl_easy_setopt(curl, CURLOPT_HTTPHEADER, hdr_list);
    }

    if (strcmp(method_cstr, "HEAD") == 0) {
        curl_easy_setopt(curl, CURLOPT_NOBODY, 1L);
    } else if (strcmp(method_cstr, "GET") != 0) {
        curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, method_cstr);
    }

    if (body_len > 0) {
        curl_easy_setopt(curl, CURLOPT_POSTFIELDS, body);
        curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE_LARGE, (curl_off_t)body_len);
    } else if (strcmp(method_cstr, "POST") == 0
               || strcmp(method_cstr, "PUT") == 0
               || strcmp(method_cstr, "PATCH") == 0) {
        curl_easy_setopt(curl, CURLOPT_POSTFIELDS, "");
        curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE_LARGE, (curl_off_t)0);
    }

    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, write_body_cb);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, res);
    curl_easy_setopt(curl, CURLOPT_HEADERFUNCTION, write_header_cb);
    curl_easy_setopt(curl, CURLOPT_HEADERDATA, res);

    CURLcode rc = curl_easy_perform(curl);
    if (rc != CURLE_OK) {
        int32_t mapped = map_curl_error(rc, res);
        if (mapped == BLOOD_AZURE_ERR_TOO_LARGE) {
            set_err(res, mapped, "HTTP response exceeded configured byte limit");
        } else if (mapped == BLOOD_AZURE_ERR_OOM) {
            set_err(res, mapped, "out of memory buffering HTTP response");
        } else if (curl_err[0] != '\0') {
            set_err(res, mapped, curl_err);
        } else {
            set_err(res, mapped, curl_easy_strerror(rc));
        }
    } else {
        long status_code = 0;
        curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status_code);
        if (status_code >= 0 && status_code <= 65535) {
            res->status = (uint16_t)status_code;
        }
        res->err_code = BLOOD_AZURE_OK;
    }

cleanup:
    if (hdr_list) {
        curl_slist_free_all(hdr_list);
    }
    curl_easy_cleanup(curl);
    free(ca_cstr);
    free(url_cstr);
    return (uint64_t)(uintptr_t)res;
}

static const blood_azure_response_t *as_res(uint64_t handle) {
    return (const blood_azure_response_t *)(uintptr_t)handle;
}

int32_t blood_azure_response_err_code(uint64_t handle) {
    const blood_azure_response_t *res = as_res(handle);
    return res ? res->err_code : BLOOD_AZURE_ERR_OOM;
}

uint16_t blood_azure_response_status(uint64_t handle) {
    const blood_azure_response_t *res = as_res(handle);
    return res ? res->status : 0u;
}

size_t blood_azure_response_err_msg_len(uint64_t handle) {
    const blood_azure_response_t *res = as_res(handle);
    return res ? strlen(res->err_msg) : 0u;
}

size_t blood_azure_response_copy_err_msg(uint64_t handle, uint8_t *dst, size_t dst_len) {
    const blood_azure_response_t *res = as_res(handle);
    if (!res || !dst || dst_len == 0) {
        return 0u;
    }
    size_t len = strlen(res->err_msg);
    size_t n = len < dst_len ? len : dst_len;
    memcpy(dst, res->err_msg, n);
    return n;
}

size_t blood_azure_response_headers_len(uint64_t handle) {
    const blood_azure_response_t *res = as_res(handle);
    return res ? res->headers.len : 0u;
}

size_t blood_azure_response_copy_headers(uint64_t handle, uint8_t *dst, size_t dst_len) {
    const blood_azure_response_t *res = as_res(handle);
    if (!res || !dst || dst_len == 0 || !res->headers.data) {
        return 0u;
    }
    size_t n = res->headers.len < dst_len ? res->headers.len : dst_len;
    memcpy(dst, res->headers.data, n);
    return n;
}

size_t blood_azure_response_body_len(uint64_t handle) {
    const blood_azure_response_t *res = as_res(handle);
    return res ? res->body.len : 0u;
}

size_t blood_azure_response_copy_body(uint64_t handle, uint8_t *dst, size_t dst_len) {
    const blood_azure_response_t *res = as_res(handle);
    if (!res || !dst || dst_len == 0 || !res->body.data) {
        return 0u;
    }
    size_t n = res->body.len < dst_len ? res->body.len : dst_len;
    memcpy(dst, res->body.data, n);
    return n;
}

void blood_azure_response_free(uint64_t handle) {
    blood_azure_response_t *res = (blood_azure_response_t *)(uintptr_t)handle;
    if (!res) {
        return;
    }
    buf_free(&res->headers);
    buf_free(&res->body);
    free(res);
}
