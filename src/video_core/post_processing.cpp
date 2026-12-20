// Copyright 2016-2026 Citra Emulator Project / Azahar Emulator Project
// Licensed under GPLv2 or any later version
// Refer to the misc/licenses/gplv2.txt file included.

#include <algorithm>
#include <cctype>
#include <set>
#include <string>
#include <string_view>
#include <vector>
#include <mutex>
#include <optional>
#include "common/common_paths.h"
#include "common/file_util.h"
#include "common/string_util.h"
#include "video_core/post_processing.h"

namespace VideoCore {

namespace {

std::string ShaderDir(bool anaglyph) {
    std::string shader_dir = FileUtil::GetUserPath(FileUtil::UserPath::ShaderDir);
    if (!FileUtil::IsDirectory(shader_dir)) {
        FileUtil::CreateDir(shader_dir);
    }
    if (anaglyph) {
        shader_dir += "anaglyph";
        if (!FileUtil::IsDirectory(shader_dir)) {
            FileUtil::CreateDir(shader_dir);
        }
    }
    return shader_dir;
}

/// The name of a shader file without its ending, for a file that ends in ".glsl" in any case
std::optional<std::string> ShaderName(const std::string& file_name) {
    const std::size_t dot_pos = file_name.rfind('.');
    if (dot_pos == std::string::npos || Common::ToLower(file_name.substr(dot_pos + 1)) != "glsl") {
        return std::nullopt;
    }
    return file_name.substr(0, dot_pos);
}

// ---------------------------------------------------------------------------------------------
// Adaptation of shaders written in other formats (libretro GLSL, plain GLSL/GLSL ES, Shadertoy)
// to the interface of the post-processing shaders (Sample(), SampleLocation(), GetResolution(),
// SetOutput(), ...). A shader that already uses that interface is left as it is.
// ---------------------------------------------------------------------------------------------

constexpr std::size_t NPOS = std::string::npos;

bool IsIdentChar(char c) {
    return std::isalnum(static_cast<unsigned char>(c)) != 0 || c == '_';
}

std::string LowerCase(std::string text) {
    for (char& c : text) {
        c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    }
    return text;
}

/// Where `token` stands as a whole word in `text` (from `from` on), or NPOS
std::size_t FindToken(const std::string& text, std::string_view token, std::size_t from = 0) {
    while ((from = text.find(token, from)) != NPOS) {
        const std::size_t end = from + token.size();
        const bool before = from == 0 || !IsIdentChar(text[from - 1]);
        const bool after = end >= text.size() || !IsIdentChar(text[end]);
        if (before && after) {
            return from;
        }
        from += 1;
    }
    return NPOS;
}

bool HasToken(const std::string& text, std::string_view token) {
    return FindToken(text, token) != NPOS;
}

void ReplaceToken(std::string& text, std::string_view from, std::string_view to) {
    std::size_t pos = 0;
    while ((pos = FindToken(text, from, pos)) != NPOS) {
        text.replace(pos, from.size(), to);
        pos += to.size();
    }
}

/// Without comments (their lines are kept) and without carriage returns
std::string StripComments(const std::string& in) {
    std::string out;
    out.reserve(in.size());
    for (std::size_t i = 0; i < in.size();) {
        if (in[i] == '\r') {
            ++i;
        } else if (in[i] == '/' && i + 1 < in.size() && in[i + 1] == '/') {
            while (i < in.size() && in[i] != '\n') {
                ++i;
            }
        } else if (in[i] == '/' && i + 1 < in.size() && in[i + 1] == '*') {
            i += 2;
            while (i + 1 < in.size() && !(in[i] == '*' && in[i + 1] == '/')) {
                if (in[i] == '\n') {
                    out += '\n';
                }
                ++i;
            }
            i = std::min(i + 2, in.size());
        } else {
            out += in[i++];
        }
    }
    return out;
}

/// The lines "#version ..." are made empty: the header has its own
void BlankVersionLines(std::string& text) {
    std::size_t line = 0;
    while (line < text.size()) {
        std::size_t end = text.find('\n', line);
        if (end == NPOS) {
            end = text.size();
        }
        std::size_t first = line;
        while (first < end && (text[first] == ' ' || text[first] == '\t')) {
            ++first;
        }
        if (text.compare(first, 8, "#version") == 0) {
            for (std::size_t i = line; i < end; ++i) {
                text[i] = ' ';
            }
        }
        line = end + 1;
    }
}

bool FirstOnLine(const std::string& text, std::size_t pos) {
    while (pos > 0 && text[pos - 1] != '\n') {
        if (text[pos - 1] != ' ' && text[pos - 1] != '\t') {
            return false;
        }
        --pos;
    }
    return true;
}

bool OnPreprocessorLine(const std::string& text, std::size_t pos) {
    std::size_t start = pos;
    while (start > 0 && text[start - 1] != '\n') {
        --start;
    }
    while (start < pos && (text[start] == ' ' || text[start] == '\t')) {
        ++start;
    }
    return start < text.size() && text[start] == '#';
}

/// Whether the shader makes a macro of that name itself (then none is made for it here)
bool DefinesMacro(const std::string& text, const std::string& name) {
    std::size_t pos = 0;
    while ((pos = text.find("#", pos)) != NPOS) {
        std::size_t i = pos + 1;
        while (i < text.size() && (text[i] == ' ' || text[i] == '\t')) {
            ++i;
        }
        if (text.compare(i, 6, "define") == 0) {
            i += 6;
            while (i < text.size() && (text[i] == ' ' || text[i] == '\t')) {
                ++i;
            }
            std::size_t end = i;
            while (end < text.size() && IsIdentChar(text[end])) {
                ++end;
            }
            if (text.compare(i, end - i, name) == 0 && end - i == name.size()) {
                return true;
            }
        }
        pos += 1;
    }
    return false;
}

/// Where a statement starts that is led by layout(...) in front of `pos`, else `pos`
std::size_t StartWithLayout(const std::string& text, std::size_t pos) {
    std::size_t b = pos;
    while (b > 0 && (text[b - 1] == ' ' || text[b - 1] == '\t')) {
        --b;
    }
    if (b == 0 || text[b - 1] != ')') {
        return pos;
    }
    int depth = 0;
    std::size_t i = b;
    while (i > 0) {
        --i;
        if (text[i] == '\n') {
            return pos;
        }
        if (text[i] == ')') {
            ++depth;
        } else if (text[i] == '(' && --depth == 0) {
            break;
        }
    }
    if (text[i] != '(') {
        return pos;
    }
    std::size_t k = i;
    while (k > 0 && (text[k - 1] == ' ' || text[k - 1] == '\t')) {
        --k;
    }
    if (k >= 6 && text.compare(k - 6, 6, "layout") == 0 && (k == 6 || !IsIdentChar(text[k - 7]))) {
        return k - 6;
    }
    return pos;
}

struct Declaration {
    std::string qualifier;
    std::string type;
    std::vector<std::string> names;
};

/// The declarations of uniforms and varyings (and, where `with_in_out`, of in and out) at the
/// top of the shader are taken out of it. The names they leave get macros in their place.
std::vector<Declaration> TakeDeclarations(std::string& text, bool with_in_out) {
    std::vector<std::string_view> qualifiers{"uniform", "varying", "COMPAT_VARYING"};
    if (with_in_out) {
        qualifiers.push_back("in");
        qualifiers.push_back("out");
    }
    static const std::vector<std::string> skipped{
        "uniform", "varying", "COMPAT_VARYING", "in",    "out",     "highp",
        "mediump", "lowp",    "COMPAT_PRECISION", "flat", "smooth", "const"};
    std::vector<Declaration> found;
    for (const std::string_view qualifier : qualifiers) {
        const bool io = qualifier == "in" || qualifier == "out";
        std::size_t pos = 0;
        while ((pos = FindToken(text, qualifier, pos)) != NPOS) {
            if (OnPreprocessorLine(text, pos)) {
                pos += qualifier.size();
                continue;
            }
            std::size_t start = StartWithLayout(text, pos);
            if (io && start == pos && !FirstOnLine(text, pos)) {
                pos += qualifier.size();
                continue;
            }
            const std::size_t semi = text.find(';', pos);
            if (semi == NPOS) {
                break;
            }
            const std::string statement = text.substr(pos, semi - pos);
            if (statement.find_first_of("(){}[]=#") != NPOS) {
                pos += qualifier.size();
                continue;
            }
            std::vector<std::string> words;
            std::string word;
            for (const char c : statement) {
                if (IsIdentChar(c)) {
                    word += c;
                } else if (!word.empty()) {
                    words.push_back(std::move(word));
                    word.clear();
                }
            }
            if (!word.empty()) {
                words.push_back(std::move(word));
            }
            Declaration declaration;
            declaration.qualifier = std::string(qualifier);
            for (const std::string& w : words) {
                if (std::find(skipped.begin(), skipped.end(), w) != skipped.end()) {
                    continue;
                }
                if (declaration.type.empty()) {
                    declaration.type = w;
                } else {
                    declaration.names.push_back(w);
                }
            }
            for (std::size_t i = start; i <= semi; ++i) {
                if (text[i] != '\n') {
                    text[i] = ' ';
                }
            }
            if (!declaration.type.empty() && !declaration.names.empty()) {
                found.push_back(std::move(declaration));
            }
            pos = semi + 1;
        }
    }
    return found;
}

bool IsVectorType(const std::string& type) {
    return type == "vec2" || type == "vec3" || type == "vec4";
}

std::string TexCoordExpr(const std::string& type) {
    if (type == "vec3") {
        return "vec3(frag_tex_coord, 0.0)";
    }
    if (type == "vec4") {
        return "vec4(frag_tex_coord, 0.0, 1.0)";
    }
    if (type == "float") {
        return "frag_tex_coord.x";
    }
    return "frag_tex_coord";
}

std::string SizeExpr(const std::string& type, bool inverse, bool output) {
    const std::string size = output ? "GetOResolution()" : "GetResolution()";
    const std::string inv = output ? "GetOInvResolution()" : "GetInvResolution()";
    if (type == "vec3") {
        return "vec3(" + (inverse ? inv : size) + ", 1.0)";
    }
    if (type == "vec4") {
        return inverse ? "vec4(" + inv + ", " + inv + ")" : "vec4(" + size + ", " + inv + ")";
    }
    if (type == "float") {
        return (inverse ? inv : size) + ".x";
    }
    return inverse ? inv : size;
}

std::string ZeroExpr(const std::string& type) {
    if (type == "int") {
        return "0";
    }
    if (type == "uint") {
        return "0u";
    }
    if (type == "bool") {
        return "false";
    }
    return type + "(0.0)";
}

/// What a name of one of the declarations stands for, or empty where nothing can
std::string MacroValue(const Declaration& d, const std::string& name) {
    const std::string lower = LowerCase(name);
    if (d.type.rfind("sampler", 0) == 0) {
        return "0";
    }
    if (d.qualifier == "out") {
        return d.type == "vec4" ? "pp_FragColor" : "";
    }
    if (d.qualifier != "uniform") {
        // varyings and in: the coordinates of the picture, or white for colors
        if (lower.rfind("col", 0) == 0 || lower.find("color") != NPOS) {
            return IsVectorType(d.type) ? d.type + "(1.0)" : "";
        }
        return TexCoordExpr(d.type);
    }
    if (lower.find("framedirection") != NPOS) {
        return d.type == "int" ? "1" : (d.type == "uint" ? "1u" : "1.0");
    }
    if (lower.find("frame") != NPOS) {
        return ZeroExpr(d.type);
    }
    const bool vector = IsVectorType(d.type) || d.type == "float";
    if (!vector) {
        return ZeroExpr(d.type);
    }
    if (lower.find("delta") != NPOS || lower.find("texel") != NPOS ||
        lower.find("pixel") != NPOS) {
        return SizeExpr(d.type, true, false);
    }
    if (lower.find("output") != NPOS || lower.find("resolution") != NPOS ||
        lower.find("viewport") != NPOS || lower.find("screen") != NPOS ||
        lower.find("window") != NPOS) {
        return SizeExpr(d.type, false, true);
    }
    if (lower.find("size") != NPOS || lower.find("input") != NPOS ||
        lower.find("source") != NPOS || lower.find("original") != NPOS) {
        return SizeExpr(d.type, false, false);
    }
    return ZeroExpr(d.type);
}

std::string MacrosFor(const std::string& text, const std::vector<Declaration>& declarations) {
    std::string macros;
    std::set<std::string> done;
    for (const Declaration& d : declarations) {
        for (const std::string& name : d.names) {
            if (!done.insert(name).second || DefinesMacro(text, name)) {
                continue;
            }
            const std::string value = MacroValue(d, name);
            if (!value.empty()) {
                macros += "#define " + name + " " + value + "\n";
            }
        }
    }
    return macros;
}

/// The texture lookups of the other formats: the one picture of the screen is what they read
constexpr std::string_view LOOKUP_MACROS = R"(
#define texture2D(s, c) SampleLocation(c)
#define texture(s, c) SampleLocation(c)
#define texture2DLod(s, c, l) SampleLocation(c)
#define textureLod(s, c, l) SampleLocation(c)
#define texture2DProj(s, c) SampleLocation((c).xy / (c).w)
)";

/// libretro GLSL (with its VERTEX and FRAGMENT parts), plain GLSL and GLSL ES
std::string AdaptLegacy(const std::string& source) {
    std::string text = StripComments(source);
    BlankVersionLines(text);
    ReplaceToken(text, "__VERSION__", "120");
    ReplaceToken(text, "gl_FragColor", "pp_FragColor");

    // Every main there is (the other part of a libretro shader is left out by its #if)
    bool renamed = false;
    std::size_t pos = 0;
    while ((pos = FindToken(text, "main", pos)) != NPOS) {
        std::size_t before = pos;
        while (before > 0 && std::isspace(static_cast<unsigned char>(text[before - 1]))) {
            --before;
        }
        std::size_t after = pos + 4;
        while (after < text.size() && std::isspace(static_cast<unsigned char>(text[after]))) {
            ++after;
        }
        const bool is_void = before >= 4 && text.compare(before - 4, 4, "void") == 0 &&
                             (before == 4 || !IsIdentChar(text[before - 5]));
        if (is_void && after < text.size() && text[after] == '(') {
            text.replace(pos, 4, "pp_legacy_main");
            renamed = true;
            pos += 14;
        } else {
            pos += 4;
        }
    }
    if (!renamed) {
        return source;
    }

    const bool libretro = HasToken(text, "VERTEX") || HasToken(text, "FRAGMENT");
    const std::vector<Declaration> declarations = TakeDeclarations(text, !libretro);

    std::string result;
    result += "#define FRAGMENT\n";
    result += MacrosFor(text, declarations);
    result += "vec4 pp_FragColor;\n";
    result += LOOKUP_MACROS;
    result += "#line 1\n";
    result += text;
    result += "\nvoid main()\n{\n"
              "    pp_FragColor = vec4(0.0, 0.0, 0.0, 1.0);\n"
              "    pp_legacy_main();\n"
              "    SetOutput(pp_FragColor);\n"
              "}\n";
    return result;
}

/// Shadertoy: void mainImage(out vec4 fragColor, in vec2 fragCoord)
std::string AdaptShadertoy(const std::string& source) {
    std::string text = StripComments(source);
    BlankVersionLines(text);
    TakeDeclarations(text, false);
    std::string result;
    result += "#define iChannel0 0\n#define iChannel1 0\n#define iChannel2 0\n#define iChannel3 0\n";
    result += "#define iResolution vec3(GetResolution(), 1.0)\n";
    result += "#define iTime 0.0\n#define iTimeDelta 0.0\n#define iFrame 0\n";
    result += "#define iMouse vec4(0.0)\n#define iDate vec4(0.0)\n";
    result += LOOKUP_MACROS;
    result += "#line 1\n";
    result += text;
    result += "\nvoid main()\n{\n"
              "    vec4 pp_color = vec4(0.0, 0.0, 0.0, 1.0);\n"
              "    mainImage(pp_color, frag_tex_coord * GetResolution());\n"
              "    SetOutput(vec4(pp_color.rgb, 1.0));\n"
              "}\n";
    return result;
}

/// The source of a shader in whatever format it is written in, for the post-processing header
std::string AdaptShaderSource(const std::string& source) {
    if (HasToken(source, "SetOutput") || HasToken(source, "SampleLocation") ||
        HasToken(source, "GetCoordinates")) {
        return source;
    }
    if (HasToken(source, "mainImage")) {
        return AdaptShadertoy(source);
    }
    return AdaptLegacy(source);
}

} // Anonymous namespace

std::vector<std::string> GetPostProcessingShaderList(bool anaglyph) {
    std::vector<std::string> shader_names;
    const auto callback = [&shader_names](u64*, const std::string& directory,
                                          const std::string& virtual_name) -> bool {
        if (!FileUtil::IsDirectory(directory + DIR_SEP + virtual_name)) {
            if (auto name = ShaderName(virtual_name)) {
                shader_names.push_back(std::move(*name));
            }
        }
        return true;
    };
    FileUtil::ForeachDirectoryEntry(nullptr, ShaderDir(anaglyph), callback);
    std::sort(shader_names.begin(), shader_names.end());
    return shader_names;
}

std::string GetPostProcessingShaderSource(bool anaglyph, std::string_view shader_name) {
    // The folder is looked through for the file, as the ending may be written in any case
    std::string shader_path;
    const auto callback = [shader_name, &shader_path](u64*, const std::string& directory,
                                                      const std::string& virtual_name) -> bool {
        const std::string physical_name = directory + DIR_SEP + virtual_name;
        const auto name = ShaderName(virtual_name);
        if (name && *name == shader_name && !FileUtil::IsDirectory(physical_name)) {
            shader_path = physical_name;
            return false;
        }
        return true;
    };
    FileUtil::ForeachDirectoryEntry(nullptr, ShaderDir(anaglyph), callback);
    if (shader_path.empty()) {
        return {};
    }
    // (As it is: in text mode, Windows would give fewer characters than the file's size)
    std::string text;
    const std::size_t read = FileUtil::ReadFileToString(false, shader_path, text);
    text.resize(read);
    return AdaptShaderSource(text);
}

namespace {
std::mutex preset_folder_mutex;
std::string preset_folder;
} // Anonymous namespace

void SetShaderPresetFolder(std::string folder) {
    if (!folder.empty() && folder.back() != '/' && folder.back() != '\\') {
        folder += DIR_SEP;
    }
    std::scoped_lock lock{preset_folder_mutex};
    preset_folder = std::move(folder);
}

std::string GetShaderPresetFolder() {
    std::scoped_lock lock{preset_folder_mutex};
    if (!preset_folder.empty()) {
        return preset_folder;
    }
    return FileUtil::GetUserPath(FileUtil::UserPath::ShaderDir) + "slang" DIR_SEP;
}

} // namespace VideoCore
