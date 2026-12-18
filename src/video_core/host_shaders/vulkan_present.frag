// Copyright 2022-2024 Citra Emulator Project / Azahar Emulator Project
// Licensed under GPLv2 or any later version
// Refer to the misc/licenses/gplv2.txt file included.

#version 450 core
#extension GL_ARB_separate_shader_objects : enable

layout (location = 0) in vec2 frag_tex_coord;
layout (location = 0) out vec4 color;

layout (push_constant, std140) uniform DrawInfo {
    mat4 modelview_matrix;
    vec4 screen_area;
    vec4 image_size;
    int screen_id_l;
    int screen_id_r;
    float output_rows;
    int reverse_interlaced;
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

layout (set = 0, binding = 0) uniform sampler2D screen_textures[3];

// The screen can be a part of a larger image (the render target its picture was drawn into, of
// which it is shown without a copy): the samples keep to that part, as the edge of an image of
// the screen's own would keep them, and take nothing of what lies beside it
vec2 ScreenCoord() {
    if (screen_area.z > screen_area.x && screen_area.w > screen_area.y) {
        return clamp(frag_tex_coord, screen_area.xy + 0.5 * image_size.zw,
                     screen_area.zw - 0.5 * image_size.zw);
    }
    return frag_tex_coord;
}

vec4 GetScreen(int screen_id) {
    vec2 coord = ScreenCoord();
#ifdef ARRAY_DYNAMIC_INDEX
    return texture(screen_textures[screen_id], coord);
#else
    switch (screen_id) {
    case 0:
        return texture(screen_textures[0], coord);
    case 1:
        return texture(screen_textures[1], coord);
    case 2:
        return texture(screen_textures[2], coord);
    }
#endif
}

void main() {
    vec4 sampled = GetScreen(screen_id_l & 3);
    color = vec4(ApplyColorControls(sampled.rgb), sampled.a);
}
