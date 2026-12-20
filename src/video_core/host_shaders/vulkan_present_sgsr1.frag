// Copyright (c) 2025, Qualcomm Innovation Center, Inc. All rights reserved.
// SPDX-License-Identifier: BSD-3-Clause
//
// Snapdragon Game Super Resolution 1, with EDGE_DIRECTION the variant of that name, from
// https://github.com/SnapdragonGameStudios/snapdragon-gsr (sgsr/v1), whose license is in
// misc/licenses/snapdragon-gsr.txt. Changed for Azahar: it draws a screen of the console, which may be a
// part of a larger image.

#version 450 core
#extension GL_ARB_separate_shader_objects : enable

layout (location = 0) in highp vec2 frag_tex_coord;
layout (location = 0) out vec4 color_out;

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
    float edge_sharpness;
};

// The colour controls ride in the spare bytes of the screen ids and the interlaced flag
// (see PresentUniformData), each as its value + 128; a byte of 0 is neutral. The exposure is in
// the top byte of the interlaced flag, the LCD grid (0 to 10) in bits 2 to 5 of screen_id_r,
// the control of the whites (7 bits, value + 64, in 63ths) in bits 1 to 7 of the interlaced flag.
float ColorControl(int packed, int shift) {
    int packed_byte = (packed >> shift) & 255;
    return packed_byte == 0 ? 0.0 : float(packed_byte - 128) / 100.0;
}

// The LCD grid: the picture is cut into the console's own pixels (240 along the shorter side of
// the screen, the longer has as many as its length says: 400 or 320) and the edges of each are
// darkened, more with a larger [strength] (0 to 1). Left out where the pixels are drawn too small
// for the grid to be seen, as it would only shimmer.
vec3 ApplyLcdGrid(vec3 c, float strength) {
    bool in_image = screen_area.z > screen_area.x && screen_area.w > screen_area.y;
    vec2 origin = in_image ? screen_area.xy : vec2(0.0);
    vec2 span = in_image ? screen_area.zw - screen_area.xy : vec2(1.0);
    vec2 texels = max(span * image_size.xy, vec2(1.0));
    vec2 cells = 240.0 * texels / min(texels.x, texels.y);
    vec2 p = (frag_tex_coord - origin) / span * cells;
    // Cells in one pixel of the display (the screen's 240 lines are output_rows pixels there;
    // no derivatives, as this is also called where only some pixels of a draw come)
    float density = 240.0 / max(output_rows, 1.0);
    float fade = 1.0 - smoothstep(0.25, 0.5, density);
    // 0 in the middle of a cell, 1 at its edges
    vec2 edge = abs(fract(p) - 0.5) * 2.0;
    float line = smoothstep(0.7, 1.0, max(edge.x, edge.y));
    float amount = strength * fade;
    // (What the lines take from the picture is given back to the rest of it)
    return c * (1.0 + 0.2 * amount) * (1.0 - 0.75 * amount * line);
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
    float exposure = ColorControl(reverse_interlaced, 24);
    float lcd = float((screen_id_r >> 2) & 15) / 10.0;
    int whites_field = (reverse_interlaced >> 1) & 127;
    float whites = whites_field == 0 ? 0.0 : float(whites_field - 64) / 63.0;
    if (brightness == 0.0 && contrast == 0.0 && saturation == 0.0 && gamma == 0.0 &&
        whiteness == 0.0 && red == 0.0 && green == 0.0 && blue == 0.0 && exposure == 0.0 &&
        whites == 0.0 && lcd == 0.0) {
        return c;
    }
    if (exposure != 0.0) {
        // In stops of light, as the camera setting of that name does (done on linear light)
        c = pow(clamp(c, 0.0, 1.0), vec3(2.2)) * exp2(1.5 * exposure);
        c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
    }
    c *= vec3(1.0 + 0.75 * red, 1.0 + 0.75 * green, 1.0 + 0.75 * blue);
    c += brightness * 0.5;
    c = (c - 0.5) * (1.0 + contrast) + 0.5;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(luma), c, 1.0 + saturation);
    c = pow(clamp(c, 0.0, 1.0), vec3(exp2(-gamma)));
    c = whiteness > 0.0 ? mix(c, vec3(1.0), whiteness * 0.8) : c * (1.0 + whiteness * 0.8);
    if (whites != 0.0) {
        // Only what is white or close to it: a colour with any channel low is left alone.
        // Above 0 the whites are brought up to pure white, below 0 they are dimmed.
        float near_white = smoothstep(0.6, 0.95, min(c.r, min(c.g, c.b)));
        c = whites > 0.0 ? mix(c, vec3(1.0), whites * near_white)
                         : c * (1.0 + 0.7 * whites * near_white);
    }
    if (lcd > 0.0) {
        c = ApplyLcdGrid(c, lcd);
    }
    return clamp(c, 0.0, 1.0);
}

layout (set = 0, binding = 0) uniform sampler2D screen_textures[3];

// What the picture's edges are looked for in: green
#define GATHER_COMPONENT 1
#define EDGE_THRESHOLD (8.0 / 255.0)

vec4 SampleScreen(highp vec2 coord) {
#ifdef ARRAY_DYNAMIC_INDEX
    return textureLod(screen_textures[screen_id_l & 3], coord, 0.0);
#else
    switch (screen_id_l & 3) {
    case 0:
        return textureLod(screen_textures[0], coord, 0.0);
    case 1:
        return textureLod(screen_textures[1], coord, 0.0);
    default:
        return textureLod(screen_textures[2], coord, 0.0);
    }
#endif
}

vec4 GatherScreen(highp vec2 coord) {
#ifdef ARRAY_DYNAMIC_INDEX
    return textureGather(screen_textures[screen_id_l & 3], coord, GATHER_COMPONENT);
#else
    switch (screen_id_l & 3) {
    case 0:
        return textureGather(screen_textures[0], coord, GATHER_COMPONENT);
    case 1:
        return textureGather(screen_textures[1], coord, GATHER_COMPONENT);
    default:
        return textureGather(screen_textures[2], coord, GATHER_COMPONENT);
    }
#endif
}

mediump float FastLanczos2(mediump float x) {
    mediump float wA = x - 4.0;
    mediump float wB = x * wA - wA;
    wA *= wA;
    return wB * wA;
}

// (`data` holds a value that goes beyond what half precision can, at edges that are just above the
// threshold)
mediump vec2 WeightY(mediump float dx, mediump float dy, mediump float c, highp vec3 data) {
    highp float std = data.x;
#ifdef EDGE_DIRECTION
    mediump vec2 dir = data.yz;

    mediump float edge_dis = (dx * dir.y) + (dy * dir.x);
    mediump float x = ((dx * dx) + (dy * dy)) +
                      ((edge_dis * edge_dis) * ((clamp((c * c) * std, 0.0, 1.0) * 0.7) + -1.0));
#else
    mediump float x = ((dx * dx) + (dy * dy)) * 0.55 + clamp(abs(c) * std, 0.0, 1.0);
#endif
    mediump float w = FastLanczos2(x);
    return vec2(w, w * c);
}

mediump vec2 EdgeDirection(mediump vec4 left, mediump vec4 right) {
    mediump float RxLz = right.x + (-left.z);
    mediump float RwLy = right.w + (-left.y);
    highp vec2 delta = vec2(RxLz + RwLy, RxLz + (-RwLy));
    highp float length_inv =
        inversesqrt((delta.x * delta.x + 3.075740e-05) + (delta.y * delta.y));
    return delta * length_inv;
}

void main() {
    mediump vec4 color = vec4(SampleScreen(frag_tex_coord).rgb, 1.0);

    highp vec2 size = image_size.xy;
    highp vec2 texel = image_size.zw;
    highp vec2 img_coord = (frag_tex_coord * size) + vec2(-0.5, 0.5);
    highp vec2 img_coord_pixel = floor(img_coord);
    highp vec2 coord = img_coord_pixel * texel;
    mediump vec2 pl = img_coord - img_coord_pixel;

    // Four columns and rows are looked at, from one before to two after. Where they are not all the
    // screen's the picture stays as it is.
    highp vec2 first = coord + vec2(-1.0, -2.0) * texel;
    highp vec2 last = coord + vec2(3.0, 2.0) * texel;
    if (any(lessThan(first, screen_area.xy - 0.01 * texel)) ||
        any(greaterThan(last, screen_area.zw + 0.01 * texel))) {
        color_out = vec4(ApplyColorControls(color.rgb), 1.0);
        return;
    }

    mediump vec4 left = GatherScreen(coord);
    mediump float center = color[GATHER_COMPONENT];
    mediump float edge_vote =
        abs(left.z - left.y) + abs(center - left.y) + abs(center - left.z);
    if (edge_vote > EDGE_THRESHOLD) {
        coord.x += texel.x;

        mediump vec4 right = GatherScreen(coord + vec2(texel.x, 0.0));
        mediump vec4 up_down;
        up_down.xy = GatherScreen(coord + vec2(0.0, -texel.y)).wz;
        up_down.zw = GatherScreen(coord + vec2(0.0, texel.y)).yx;

        mediump float mean = (left.y + left.z + right.x + right.w) * 0.25;
        left -= vec4(mean);
        right -= vec4(mean);
        up_down -= vec4(mean);
        center -= mean;

        mediump float sum = dot(abs(left), vec4(1.0)) + dot(abs(right), vec4(1.0)) +
                            dot(abs(up_down), vec4(1.0));
#ifdef EDGE_DIRECTION
        highp float sum_mean = 1.014185e+01 / sum;
        highp vec3 data = vec3(sum_mean * sum_mean, EdgeDirection(left, right));
#else
        highp vec3 data = vec3(2.181818 / sum, 0.0, 0.0);
#endif

        mediump vec2 aWY = WeightY(pl.x, pl.y + 1.0, up_down.x, data);
        aWY += WeightY(pl.x - 1.0, pl.y + 1.0, up_down.y, data);
        aWY += WeightY(pl.x - 1.0, pl.y - 2.0, up_down.z, data);
        aWY += WeightY(pl.x, pl.y - 2.0, up_down.w, data);
        aWY += WeightY(pl.x + 1.0, pl.y - 1.0, left.x, data);
        aWY += WeightY(pl.x, pl.y - 1.0, left.y, data);
        aWY += WeightY(pl.x, pl.y, left.z, data);
        aWY += WeightY(pl.x + 1.0, pl.y, left.w, data);
        aWY += WeightY(pl.x - 1.0, pl.y - 1.0, right.x, data);
        aWY += WeightY(pl.x - 2.0, pl.y - 1.0, right.y, data);
        aWY += WeightY(pl.x - 2.0, pl.y, right.z, data);
        aWY += WeightY(pl.x - 1.0, pl.y, right.w, data);

        mediump float final_y = aWY.y / aWY.x;
        mediump float max_y = max(max(left.y, left.z), max(right.x, right.w));
        mediump float min_y = min(min(left.y, left.z), min(right.x, right.w));
        mediump float delta_y = clamp(edge_sharpness * final_y, min_y, max_y) - center;

        // Smooth high contrast input
        delta_y = clamp(delta_y, -23.0 / 255.0, 23.0 / 255.0);
        color.rgb = clamp(color.rgb + vec3(delta_y), 0.0, 1.0);
    }

    color_out = vec4(ApplyColorControls(color.rgb), 1.0);
}
