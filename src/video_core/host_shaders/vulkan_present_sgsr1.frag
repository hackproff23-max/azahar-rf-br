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

// SO_BOTOES: nos menus de batalha, apaga o fundo da tela de baixo
vec4 PokeSample(int id, vec2 uv) {
    if (id == 0) return textureLod(screen_textures[0], uv, 0.0);
    if (id == 1) return textureLod(screen_textures[1], uv, 0.0);
    return textureLod(screen_textures[2], uv, 0.0);
}

bool PokeInPoly(vec2 p, vec2 v[7], int n) {
    bool inside = false;
    for (int i = 0, j = n - 1; i < n; j = i++) {
        if ((v[i].y > p.y) != (v[j].y > p.y) &&
            p.x < (v[j].x - v[i].x) * (p.y - v[i].y) / (v[j].y - v[i].y) + v[i].x) {
            inside = !inside;
        }
    }
    return inside;
}

bool PokeBox(vec2 p, float x0, float y0, float x1, float y1) {
    return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
}

int PokeHit(int id, vec2 origin, vec2 span, int ax, int ay, bool fx, bool fy, vec2 pt, vec3 rgb, float tol) {
    vec2 n = pt / vec2(320.0, 240.0);
    vec2 t = vec2(0.0);
    t[ax] = fx ? 1.0 - n.x : n.x;
    t[ay] = fy ? 1.0 - n.y : n.y;
    return distance(PokeSample(id, origin + t * span).rgb, rgb / 255.0) < tol ? 1 : 0;
}

// SO_BOTOES v2: telas extras
int PokeExtra(int id, vec2 origin, vec2 span, int ax, int ay, bool fx, bool fy) {
    // mapa ORAS
    {
        int h = 0;
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(290, 50), vec3(209, 92, 77), 0.16);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(290, 150), vec3(200, 55, 59), 0.16);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(10, 228), vec3(110, 109, 123), 0.16);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(300, 228), vec3(109, 109, 119), 0.16);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(120, 8), vec3(26, 18, 4), 0.16);
        if (h >= 4) return 1;
    }
    // menu ORAS
    {
        int h = 0;
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(160, 190), vec3(212, 211, 225), 0.14);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(160, 62), vec3(241, 240, 245), 0.14);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(60, 10), vec3(101, 101, 101), 0.14);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(60, 228), vec3(102, 102, 102), 0.14);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(250, 190), vec3(212, 211, 225), 0.14);
        if (h >= 4) return 2;
    }
    // batalha ORAS
    {
        int h = 0;
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(130, 80), vec3(233, 58, 1), 0.22);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(190, 125), vec3(233, 1, 1), 0.22);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(25, 45), vec3(255, 255, 255), 0.22);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(25, 208), vec3(244, 193, 73), 0.22);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(130, 232), vec3(56, 57, 57), 0.22);
        if (h >= 4) return 3;
    }
    // golpes ORAS
    {
        int h = 0;
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(160, 30), vec3(170, 145, 144), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(160, 75), vec3(223, 62, 6), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(22, 222), vec3(153, 137, 93), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(250, 232), vec3(87, 204, 118), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(268, 220), vec3(42, 178, 222), 0.18);
        if (h >= 4) return 4;
    }
    // menu USUM
    {
        int h = 0;
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(160, 12), vec3(246, 233, 119), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(12, 60), vec3(226, 198, 36), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(160, 222), vec3(247, 231, 113), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(8, 230), vec3(108, 194, 251), 0.18);
        h += PokeHit(id, origin, span, ax, ay, fx, fy, vec2(200, 232), vec3(2, 185, 245), 0.18);
        if (h >= 4) return 5;
    }
    return 0;
}

void PokeOverlay() {
    bool in_image = screen_area.z > screen_area.x && screen_area.w > screen_area.y;
    vec2 origin = in_image ? screen_area.xy : vec2(0.0);
    vec2 span = in_image ? screen_area.zw - screen_area.xy : vec2(1.0);
    vec2 q = (frag_tex_coord - origin) / span;
    vec2 dx = dFdx(q);
    vec2 dy = dFdy(q);
    // so a tela de baixo (320x240, proporcao 4:3)
    vec2 texels = max(span * image_size.xy, vec2(1.0));
    float ratio = max(texels.x, texels.y) / min(texels.x, texels.y);
    if (abs(ratio - 4.0 / 3.0) > 0.05) return;

    // descobre a orientacao da textura (ela costuma vir girada)
    int ax = abs(dx.x) > abs(dx.y) ? 0 : 1;
    int ay = 1 - ax;
    bool fx = dx[ax] < 0.0;
    bool fy = dy[ay] < 0.0;
    vec2 p = vec2(fx ? 1.0 - q[ax] : q[ax], fy ? 1.0 - q[ay] : q[ay]) * vec2(320.0, 240.0);
    int id = screen_id_l & 3;

    // pontos de referencia: x, y (tela 320x240)
    const vec2 mp[5] = vec2[](vec2(6, 48), vec2(6, 135), vec2(310, 70), vec2(117, 232), vec2(205, 232));
    const vec3 mc[5] = vec3[](vec3(81, 200, 0), vec3(248, 152, 78), vec3(250, 62, 250),
                              vec3(56, 184, 221), vec3(51, 172, 219));
    const vec2 ap[5] = vec2[](vec2(6, 48), vec2(20, 105), vec2(6, 135), vec2(100, 20), vec2(4, 216));
    const vec3 ac[5] = vec3[](vec3(24, 59, 0), vec3(30, 56, 39), vec3(70, 46, 22),
                              vec3(45, 60, 69), vec3(130, 205, 253));
    int mainHits = 0;
    int atkHits = 0;
    for (int i = 0; i < 10; i++) {
        bool isMain = i < 5;
        int k = i % 5;
        vec2 n = (isMain ? mp[k] : ap[k]) / vec2(320.0, 240.0);
        vec2 t = vec2(0.0);
        t[ax] = fx ? 1.0 - n.x : n.x;
        t[ay] = fy ? 1.0 - n.y : n.y;
        vec3 c = PokeSample(id, origin + t * span).rgb;
        vec3 alvo = (isMain ? mc[k] : ac[k]) / 255.0;
        if (distance(c, alvo) < (isMain ? 0.30 : 0.18)) {
            if (isMain) mainHits++; else atkHits++;
        }
    }

    bool keep = true;
    int extra = PokeExtra(id, origin, span, ax, ay, fx, fy);
    if (mainHits >= 4) {
        vec2 poke[7] = vec2[](vec2(0, 32), vec2(43, 44), vec2(73, 66), vec2(91, 117), vec2(0, 118), vec2(0), vec2(0));
        vec2 bag[7] = vec2[](vec2(0, 122), vec2(90, 123), vec2(71, 176), vec2(48, 197), vec2(0, 224), vec2(0), vec2(0));
        vec2 fight[7] = vec2[](vec2(320, 17), vec2(282, 41), vec2(233, 114), vec2(230, 124), vec2(245, 176), vec2(281, 222), vec2(320, 236));
        vec2 run[7] = vec2[](vec2(96, 240), vec2(115, 209), vec2(160, 184), vec2(214, 209), vec2(235, 240), vec2(0), vec2(0));
        keep = PokeBox(p, 0.0, 0.0, 40.0, 33.0) || PokeInPoly(p, poke, 5) ||
               PokeInPoly(p, bag, 5) || PokeInPoly(p, fight, 7) || PokeInPoly(p, run, 5);
    } else if (atkHits >= 4) {
        // quatro golpes, texto "L + A" e botao voltar
        keep = PokeBox(p, 144.0, 22.0, 320.0, 73.0) || PokeBox(p, 144.0, 73.5, 320.0, 123.0) ||
               PokeBox(p, 144.0, 123.5, 320.0, 172.0) || PokeBox(p, 144.0, 172.5, 320.0, 222.0) ||
               PokeBox(p, 204.0, 2.0, 320.0, 19.0) || PokeBox(p, 0.0, 206.0, 38.0, 240.0);
    } else if (extra == 1) { // mapa ORAS
        keep = PokeBox(p, 0.0, 6.0, 244.0, 192.0) ||
               PokeBox(p, 46.0, 208.0, 196.0, 240.0);
    } else if (extra == 2) { // menu ORAS
        keep = PokeBox(p, 5.0, 42.0, 156.0, 79.0) ||
               PokeBox(p, 165.0, 42.0, 316.0, 79.0) ||
               PokeBox(p, 5.0, 100.0, 156.0, 139.0) ||
               PokeBox(p, 165.0, 100.0, 316.0, 139.0) ||
               PokeBox(p, 290.0, 218.0, 315.0, 236.0);
    } else if (extra == 3) { // batalha ORAS
        keep = length((p - vec2(159, 105)) / vec2(110, 80)) < 1.0 ||
               PokeBox(p, 0.0, 183.0, 91.0, 240.0) ||
               PokeBox(p, 115.0, 203.0, 206.0, 240.0) ||
               length((p - vec2(288, 236)) / vec2(55, 56)) < 1.0;
    } else if (extra == 4) { // golpes ORAS
        keep = PokeBox(p, 0.0, 36.0, 156.0, 98.0) ||
               PokeBox(p, 165.0, 46.0, 320.0, 98.0) ||
               PokeBox(p, 0.0, 106.0, 156.0, 159.0) ||
               PokeBox(p, 165.0, 106.0, 320.0, 159.0) ||
               PokeBox(p, 256.0, 199.0, 320.0, 240.0);
    } else if (extra == 5) { // menu USUM
        keep = PokeBox(p, 27.0, 30.0, 146.0, 91.0) ||
               PokeBox(p, 178.0, 30.0, 290.0, 91.0) ||
               PokeBox(p, 27.0, 91.0, 146.0, 149.0) ||
               PokeBox(p, 178.0, 91.0, 290.0, 149.0) ||
               PokeBox(p, 27.0, 150.0, 146.0, 208.0) ||
               PokeBox(p, 178.0, 150.0, 290.0, 208.0) ||
               PokeBox(p, 0.0, 209.0, 40.0, 240.0) ||
               PokeBox(p, 182.0, 207.0, 320.0, 240.0);
    }
    if (!keep) discard;
}

void main() {
    PokeOverlay();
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
