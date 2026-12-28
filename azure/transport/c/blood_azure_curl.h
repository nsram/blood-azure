#ifndef BLOOD_AZURE_CURL_H
#define BLOOD_AZURE_CURL_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define BLOOD_AZURE_OK 0
#define BLOOD_AZURE_ERR_INVALID -1
#define BLOOD_AZURE_ERR_TIMEOUT -2
#define BLOOD_AZURE_ERR_CONNECT -3
#define BLOOD_AZURE_ERR_TLS -4
#define BLOOD_AZURE_ERR_TOO_LARGE -5
#define BLOOD_AZURE_ERR_IO -6
#define BLOOD_AZURE_ERR_OOM -7

/*
 * Performs a single blocking HTTP/HTTPS request using libcurl.
 *
 * headers encodes zero or more pairs as:
 *   [u32_le name_len][name_bytes][u32_le val_len][val_bytes]
 *
 * If verify_tls != 0, libcurl enforces both CURLOPT_SSL_VERIFYPEER=1 and
 * CURLOPT_SSL_VERIFYHOST=2. When ca_bundle_len > 0, CURLOPT_CAINFO is set to
 * the given PEM CA bundle path while keeping peer and hostname verification on.
 *
 * Returns an opaque non-zero handle that must be released with
 * blood_azure_response_free(), or 0 only if the handle itself could not be
 * allocated.
 */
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
    uint32_t verify_tls);

int32_t blood_azure_response_err_code(uint64_t handle);
uint16_t blood_azure_response_status(uint64_t handle);
size_t blood_azure_response_err_msg_len(uint64_t handle);
size_t blood_azure_response_copy_err_msg(uint64_t handle, uint8_t *dst, size_t dst_len);
size_t blood_azure_response_headers_len(uint64_t handle);
size_t blood_azure_response_copy_headers(uint64_t handle, uint8_t *dst, size_t dst_len);
size_t blood_azure_response_body_len(uint64_t handle);
size_t blood_azure_response_copy_body(uint64_t handle, uint8_t *dst, size_t dst_len);
void blood_azure_response_free(uint64_t handle);

#ifdef __cplusplus
}
#endif

#endif /* BLOOD_AZURE_CURL_H */
