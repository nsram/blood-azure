#include "blood_azure_curl.h"

#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void append_u32_le(uint8_t *buf, size_t *off, uint32_t v) {
    buf[(*off)++] = (uint8_t)(v & 0xFFu);
    buf[(*off)++] = (uint8_t)((v >> 8) & 0xFFu);
    buf[(*off)++] = (uint8_t)((v >> 16) & 0xFFu);
    buf[(*off)++] = (uint8_t)((v >> 24) & 0xFFu);
}

static void append_hdr(uint8_t *buf, size_t *off, const char *name, const char *val) {
    uint32_t nl = (uint32_t)strlen(name);
    uint32_t vl = (uint32_t)strlen(val);
    append_u32_le(buf, off, nl);
    memcpy(buf + *off, name, nl);
    *off += nl;
    append_u32_le(buf, off, vl);
    memcpy(buf + *off, val, vl);
    *off += vl;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "usage: %s <base_url>\n", argv[0]);
        return 2;
    }
    const char *base = argv[1];
    char url[512];

    /* 1. GET with custom header and response header check */
    snprintf(url, sizeof(url), "%s/echo", base);
    uint8_t hdrs[256];
    size_t hdrs_len = 0;
    append_hdr(hdrs, &hdrs_len, "X-Test-Header", "blood-azure-ok");
    uint64_t h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)url, strlen(url),
        hdrs, hdrs_len,
        NULL, 0,
        NULL, 0,
        2000, 5000, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_OK);
    assert(blood_azure_response_status(h) == 200);
    size_t blen = blood_azure_response_body_len(h);
    assert(blen > 0);
    uint8_t *body = (uint8_t *)malloc(blen + 1u);
    assert(body != NULL);
    assert(blood_azure_response_copy_body(h, body, blen) == blen);
    body[blen] = '\0';
    assert(strstr((const char *)body, "blood-azure-ok") != NULL);
    free(body);
    assert(blood_azure_response_headers_len(h) > 0);
    blood_azure_response_free(h);

    /* 2. POST binary body with embedded NUL bytes */
    snprintf(url, sizeof(url), "%s/binary", base);
    const uint8_t bin_payload[6] = { 0x00, 0x01, 0x00, 0xFE, 0xFF, 0x00 };
    h = blood_azure_http_send(
        (const uint8_t *)"POST", 4,
        (const uint8_t *)url, strlen(url),
        NULL, 0,
        bin_payload, sizeof(bin_payload),
        NULL, 0,
        2000, 5000, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_OK);
    assert(blood_azure_response_status(h) == 200);
    assert(blood_azure_response_body_len(h) == sizeof(bin_payload));
    uint8_t bin_out[6];
    assert(blood_azure_response_copy_body(h, bin_out, sizeof(bin_out)) == sizeof(bin_payload));
    assert(memcmp(bin_payload, bin_out, sizeof(bin_payload)) == 0);
    blood_azure_response_free(h);

    /* 3. Bounded response body limit triggers BLOOD_AZURE_ERR_TOO_LARGE */
    snprintf(url, sizeof(url), "%s/large", base);
    h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)url, strlen(url),
        NULL, 0,
        NULL, 0,
        NULL, 0,
        2000, 5000, 1024, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_ERR_TOO_LARGE);
    blood_azure_response_free(h);

    /* 4. Timeout triggers BLOOD_AZURE_ERR_TIMEOUT */
    snprintf(url, sizeof(url), "%s/slow", base);
    h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)url, strlen(url),
        NULL, 0,
        NULL, 0,
        NULL, 0,
        2000, 150, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_ERR_TIMEOUT);
    blood_azure_response_free(h);

    /* 5. Redirects are NOT followed (returns 302 directly) */
    snprintf(url, sizeof(url), "%s/redirect", base);
    h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)url, strlen(url),
        NULL, 0,
        NULL, 0,
        NULL, 0,
        2000, 5000, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_OK);
    assert(blood_azure_response_status(h) == 302);
    blood_azure_response_free(h);

    /* 6. CRLF header injection rejected as BLOOD_AZURE_ERR_INVALID */
    hdrs_len = 0;
    append_hdr(hdrs, &hdrs_len, "X-Bad", "ok\r\nEvil: injected");
    h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)url, strlen(url),
        hdrs, hdrs_len,
        NULL, 0,
        NULL, 0,
        2000, 5000, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_ERR_INVALID);
    blood_azure_response_free(h);

    /* 7. Unsupported protocol (file://) rejected */
    const char *file_url = "file:///etc/hosts";
    h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)file_url, strlen(file_url),
        NULL, 0,
        NULL, 0,
        NULL, 0,
        2000, 5000, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_ERR_INVALID);
    blood_azure_response_free(h);

    /* 8. NUL byte in CA bundle path rejected */
    const uint8_t bad_ca[] = {'/', 't', 'm', 'p', '\0', 'x'};
    h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)"https://127.0.0.1:1/", 20,
        NULL, 0,
        NULL, 0,
        bad_ca, sizeof(bad_ca),
        500, 1000, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) == BLOOD_AZURE_ERR_INVALID);
    blood_azure_response_free(h);

    /* 9. Custom CA bundle path allocation & cleanup on unreachable endpoint */
    const char *fake_ca = "/tmp/blood-azure-nonexistent-ca.pem";
    h = blood_azure_http_send(
        (const uint8_t *)"GET", 3,
        (const uint8_t *)"https://127.0.0.1:1/", 20,
        NULL, 0,
        NULL, 0,
        (const uint8_t *)fake_ca, strlen(fake_ca),
        500, 1000, 65536, 1);
    assert(h != 0);
    assert(blood_azure_response_err_code(h) != BLOOD_AZURE_OK);
    blood_azure_response_free(h);

    printf("test_transport_asan: ALL 9 CHECKS PASSED\n");
    return 0;
}
