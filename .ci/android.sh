#!/bin/bash -ex

export NDK_CCACHE=$(which ccache)

if [ ! -z "${ANDROID_KEYSTORE_B64}" ]; then
    export ANDROID_KEYSTORE_FILE="${GITHUB_WORKSPACE}/ks.jks"
    base64 --decode <<< "${ANDROID_KEYSTORE_B64}" > "${ANDROID_KEYSTORE_FILE}"
fi

cd src/android
chmod +x ./gradlew

# librashader, where .ci/build-librashader.sh put it: with it the app offers downloading
# libretro's shader pack and running its RetroArch presets
GRADLE_ARGS=()
if [ -n "${SHADER_RUNTIME:-}" ] && [ -f "${SHADER_RUNTIME}/arm64-v8a/librashader.so" ]; then
    GRADLE_ARGS+=("-PshaderRuntime=${SHADER_RUNTIME}")
fi

if [[ "$TARGET" == "googleplay" ]]; then
    ./gradlew assembleGooglePlayRelease "${GRADLE_ARGS[@]}"
else
    ./gradlew assembleVanillaRelease "${GRADLE_ARGS[@]}"
fi

ccache -s -v

if [ ! -z "${ANDROID_KEYSTORE_B64}" ]; then
    rm "${ANDROID_KEYSTORE_FILE}"
fi
