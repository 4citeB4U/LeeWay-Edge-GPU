#pragma once
#include <cstddef>
#include <cstdint>

extern "C" int leeway_sha256d_batch_v1(
  const uint8_t* header, size_t header_bytes, uint32_t start, uint32_t count,
  uint8_t* output, size_t output_bytes);
