#!/bin/bash -ex

# Builds librashader (https://github.com/SnowflakePowered/librashader) for arm64-v8a and puts
# librashader.so and the libc++_shared.so it needs in shader-runtime/arm64-v8a, where the
# Gradle build picks them up through -PshaderRuntime (see src/android/app/shader_runtime.gradle.kts).
# With librashader in the app, the post-processing shader setting offers downloading libretro's
# shader pack and running its RetroArch presets. Without it the app does not offer them.
#
# The commit is the one whose headers are in src/video_core/renderer_vulkan/librashader/.

LIBRASHADER_COMMIT=9d0116f86aadb866b0275b19a9fe48ee29b165e7
OUT_DIR="${GITHUB_WORKSPACE:-$PWD}/shader-runtime/arm64-v8a"

if [ -f "$OUT_DIR/librashader.so" ] && [ -f "$OUT_DIR/libc++_shared.so" ]; then
    echo "librashader already built (cache)"
    exit 0
fi

# The NDK: the one the app is built with, installed if the runner does not have it
NDK_VERSION=27.3.13750724
if [ ! -d "${ANDROID_SDK_ROOT}/ndk/${NDK_VERSION}" ]; then
    echo "y" | "${ANDROID_SDK_ROOT}/cmdline-tools/latest/bin/sdkmanager" "ndk;${NDK_VERSION}"
fi
export ANDROID_NDK_HOME="${ANDROID_SDK_ROOT}/ndk/${NDK_VERSION}"
export ANDROID_NDK_ROOT="${ANDROID_NDK_HOME}"

rustup target add aarch64-linux-android
if ! cargo ndk --version >/dev/null 2>&1; then
    cargo install cargo-ndk --locked
fi

LIBRASHADER_DIR="$(mktemp -d)/librashader"
git clone https://github.com/SnowflakePowered/librashader.git "$LIBRASHADER_DIR"
git -C "$LIBRASHADER_DIR" checkout "$LIBRASHADER_COMMIT"

# Vulkan only: that is the renderer the Android app is built with.
# (cargo-ndk looks for Cargo.toml in the current directory, --manifest-path is not enough)
(cd "$LIBRASHADER_DIR" && cargo ndk -t arm64-v8a --platform 29 build \
    --release \
    --package librashader-capi \
    --no-default-features \
    --features runtime-vulkan)

BUILT_SO="$(find "$LIBRASHADER_DIR/target/aarch64-linux-android/release" \
    -maxdepth 1 -name 'liblibrashader*.so' | head -n 1)"
if [ -z "$BUILT_SO" ]; then
    echo "librashader build produced no .so" >&2
    ls "$LIBRASHADER_DIR/target/aarch64-linux-android/release" >&2 || true
    exit 1
fi

mkdir -p "$OUT_DIR"
cp "$BUILT_SO" "$OUT_DIR/librashader.so"
"${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-strip" \
    "$OUT_DIR/librashader.so" || true
cp "${ANDROID_NDK_HOME}/toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so" \
    "$OUT_DIR/libc++_shared.so"

ls -la "$OUT_DIR"
