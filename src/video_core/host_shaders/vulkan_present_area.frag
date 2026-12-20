// Copyright 2026 Azahar Emulator Project
// Licensed under GPLv2 or any later version
// Refer to the license.txt file included.

// A screen shown smaller than its image (the resolution it is rendered at is above the display's):
// each pixel of the display gets the average of all of the image's pixels it covers, each by the
// part of it that is covered, so that what was rendered beyond the display's pixels smooths the
// picture (supersampling). One filtered sample, as the screen is drawn otherwise, takes four of the
// image's pixels with weights that change from one pixel of the display to the next, and from twice
// the display's size on leaves pixels of the image out altogether.
//
// The pixels covered are taken two at a time along each side: one filtered sample between two of
// them, nearer the one more of which is covered, is their weighted sum. Up to six a side (three
// samples, nine in all; four for an image up to three times the display's size); of a larger image
// the middle five pixels' width is averaged. Needs a sampler that filters.
//
// The average is of the pixels' values, as the console's own filter takes it where a game has its
// picture halved on the way to the screen (and as a filtered sample mixes two pixels: an average
// of the light they give would need every pixel read by itself, four times the samples).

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

// How much of the two pixels from `first` on lies between `low` and `high` (x: both together),
// and where between their centres a filtered sample is their sum by those parts (y, in pixels)
highp vec2 Pair(highp float first, highp float low, highp float high) {
    highp float one = clamp(min(first + 1.0, high) - max(first, low), 0.0, 1.0);
    highp float other = clamp(min(first + 2.0, high) - max(first + 1.0, low), 0.0, 1.0);
    highp float both = one + other;
    return vec2(both, first + 0.5 + other / max(both, 1e-6));
}

void main() {
    // Where the pixel of the display lies in the image, in the image's pixels, and how many of
    // them it covers along each of the image's sides (the screens lie on their side in the image,
    // so of the two derivatives of a coordinate one is zero). Not less than one: an image shown
    // larger along a side is filtered along it as one sample would.
    highp vec2 at = frag_tex_coord * image_size.xy;
    highp vec2 span = clamp(abs(dFdx(at)) + abs(dFdy(at)), vec2(1.0), vec2(5.0));
    highp vec2 low = at - 0.5 * span;
    highp vec2 high = at + 0.5 * span;
    // Nothing of what lies beside the screen in a larger image, nor past the image's edge
    highp vec2 area_low = vec2(0.0);
    highp vec2 area_high = image_size.xy;
    if (screen_area.z > screen_area.x && screen_area.w > screen_area.y) {
        area_low = screen_area.xy * image_size.xy;
        area_high = screen_area.zw * image_size.xy;
    }
    low = clamp(low, area_low, area_high - 1.0);
    high = clamp(high, low + 1.0, area_high);

    highp vec2 first = floor(low);
    mediump vec3 sum = vec3(0.0);
    highp float covered = 0.0;
    for (int row = 0; row < 3; row++) {
        highp vec2 along = Pair(first.y + 2.0 * float(row), low.y, high.y);
        if (along.x <= 0.0) {
            continue;
        }
        for (int column = 0; column < 3; column++) {
            highp vec2 across = Pair(first.x + 2.0 * float(column), low.x, high.x);
            if (across.x <= 0.0) {
                continue;
            }
            highp float part = across.x * along.x;
            sum += SampleScreen(vec2(across.y, along.y) * image_size.zw) * part;
            covered += part;
        }
    }
    color_out = vec4(ApplyColorControls(sum / max(covered, 1e-6)), 1.0);
}
