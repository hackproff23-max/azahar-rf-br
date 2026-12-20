// Copyright 2026 Citra Emulator Project / Azahar Emulator Project
// Licensed under GPLv2 or any later version
// Refer to the misc/licenses/gplv2.txt file included.

#pragma once

namespace VideoCore {

/**
 * Isolated, stateless policy telling an "overlay" draw (dialogue balloons and the rest of the
 * interface) from a draw of the scene.
 *
 * The 3DS passes every fragment of a draw through when its depth test is off, and also when it is
 * on with the function "always"; the host pipelines are set up the same way. A draw that is not
 * tested against the depth buffer cannot be hidden behind scene geometry, which is what makes it an
 * interface draw. Whether it also writes depth is left out of the decision: games often leave the
 * depth writes on while drawing the interface, and requiring them off missed those draws.
 *
 * Pure C++ with no Vulkan, OpenGL, RasterizerCache, or PicaCore dependencies for headless testing.
 * It keeps no state, so it has nothing to bound or reset.
 */
class OverlayDrawPolicy {
public:
    struct Input {
        /// The depth test enable bit of the output merger
        bool depth_test_enabled;
        /// Whether the depth function is "always" (read where the test is on)
        bool depth_func_always;
    };

    [[nodiscard]] static constexpr bool IsOverlay(const Input& in) noexcept {
        return !in.depth_test_enabled || in.depth_func_always;
    }
};

} // namespace VideoCore
