// Copyright 2026 Azahar Emulator Project
// Licensed under GPLv2 or any later version
// Refer to the license.txt file included.

// A screen enlarged with linear filtering and sharpened: what a pixel differs from its surroundings is
// made more of. A sixth of what Snapdragon Game Super Resolution costs.

#version 450 core
#extension GL_ARB_separate_shader_objects : enable

layout (location = 0) in highp vec2 frag_tex_coord;
layout (location = 0) out mediump vec4 color_out;

layout (push_constant, std140) uniform DrawInfo {
    mat4 modelview_matrix;
    // The part of the image that is the screen: its lowest and highest coordinates
    vec4 screen_area;
    // Its size in pixels, and that of a pixel
    vec4 image_size;
    int screen_id_l;
    int screen_id_r;
    float output_rows;
    int reverse_interlaced;
    // 0 to 2
    float sharpness;
};

// The colour controls ride in the spare bytes of the screen ids and the interlaced flag
// (see PresentUniformData), each as its value + 128; a byte of 0 is neutral
float ColorControl(int packed, int shift) {
    int packed_byte = (packed >> shift) & 255;
    return packed_byte == 0 ? 0.0 : float(packed_byte - 128) / 100.0;
}

vec3 ApplyColorControls(vec3 c) {
    float brightness = ColorControl(screen_id_l, 8);
    float contrast = ColorControl(screen_id_l, 16);
    float saturation = ColorControl(screen_id_l, 24);
    float gamma = ColorControl(screen_id_r, 8);
    float whiteness = ColorControl(screen_id_r, 16);
    float red = ColorControl(screen_id_r, 24);
    float green = ColorControl(reverse_interlaced, 8);
    float blue = ColorControl(reverse_interlaced, 16);
    if (brightness == 0.0 && contrast == 0.0 && saturation == 0.0 && gamma == 0.0 &&
        whiteness == 0.0 && red == 0.0 && green == 0.0 && blue == 0.0) {
        return c;
    }
    c *= vec3(1.0 + 0.75 * red, 1.0 + 0.75 * green, 1.0 + 0.75 * blue);
    c += brightness * 0.5;
    c = (c - 0.5) * (1.0 + contrast) + 0.5;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(luma), c, 1.0 + saturation);
    c = pow(clamp(c, 0.0, 1.0), vec3(exp2(-gamma)));
    c = whiteness > 0.0 ? mix(c, vec3(1.0), whiteness * 0.8) : c * (1.0 + whiteness * 0.8);
    return clamp(c, 0.0, 1.0);
}

layout (set = 0, binding = 0) uniform mediump sampler2D screen_textures[3];

mediump vec3 SampleScreen(highp vec2 coord) {
#ifdef ARRAY_DYNAMIC_INDEX
    return textureLod(screen_textures[screen_id_l & 3], coord, 0.0).rgb;
#else
    switch (screen_id_l & 3) {
    case 0:
        return textureLod(screen_textures[0], coord, 0.0).rgb;
    case 1:
        return textureLod(screen_textures[1], coord, 0.0).rgb;
    default:
        return textureLod(screen_textures[2], coord, 0.0).rgb;
    }
#endif
}

void main() {
    highp vec2 across = vec2(image_size.z, 0.0);
    highp vec2 along = vec2(0.0, image_size.w);
    mediump vec3 color = SampleScreen(frag_tex_coord);
    mediump vec3 around = SampleScreen(frag_tex_coord - across) +
                          SampleScreen(frag_tex_coord + across) +
                          SampleScreen(frag_tex_coord - along) +
                          SampleScreen(frag_tex_coord + along);
    // (Within bounds, as a hard edge would get a border)
    mediump vec3 delta =
        clamp((color - 0.25 * around) * (0.5 * sharpness), -31.0 / 255.0, 31.0 / 255.0);
    color_out = vec4(ApplyColorControls(color + delta), 1.0);
}
