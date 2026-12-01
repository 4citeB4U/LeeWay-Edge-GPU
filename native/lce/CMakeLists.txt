# LEEWAY HEADER — DO NOT REMOVE
# REGION: LEEWAY.LCE.NATIVE.LINUX
# TAG: LEEWAY.LCE.SHA256D.BUILD.V1
# WHAT: Build the existing bounded SHA256d source for Linux and Windows hosts.
# WHY: Reuse one mathematical source without creating a second computational engine.
# AUTHORITY: Candidate build only; execution still requires existing owners.
cmake_minimum_required(VERSION 3.20)
project(LeeWayLceSha256d LANGUAGES CXX)
add_library(leeway_lce_sha256d SHARED ../windows/software-gpu/leeway-sha256d.cpp)
target_compile_features(leeway_lce_sha256d PRIVATE cxx_std_17)
add_executable(leeway_sha256d_cli leeway-sha256d-cli.cpp)
target_compile_features(leeway_sha256d_cli PRIVATE cxx_std_17)
target_link_libraries(leeway_sha256d_cli PRIVATE leeway_lce_sha256d)
