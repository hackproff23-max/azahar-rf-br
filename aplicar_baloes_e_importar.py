#!/usr/bin/env python3
"""
aplicar_baloes_e_importar.py - dois recursos novos no Azahar (repo azahar-rf-br).

Rode DENTRO do repo (~/azahar-rf-br), depois do aplicar_controle_brilho.py:

    python aplicar_baloes_e_importar.py

1) Controle "Brilho dos balões de conversa" (20 a 100, padrao 100 = nada muda), por jogo,
   no mesmo dialogo "Controles de cor" do menu do jogo. Vale para os desenhos feitos sem
   teste de profundidade (e a interface do jogo: balao de fala, menus, HUD), nos dois
   geradores de shader (SPIR-V e GLSL).
2) "Importar shader..." no navegador de shaders de pos-processamento, e a pasta
   "pos-processamento" criada sozinha na pasta do Azahar (com acesso a todos os arquivos):
   o pacote do libretro baixado fica la, e o que voce importa tambem.
     .glsl           -> <pasta do Azahar>/shaders/
     .slangp/.slang  -> pos-processamento/slang/importados/
     .zip            -> pos-processamento/slang/importados/<nome do zip>/

Tudo e verificado antes: se algum trecho nao for achado, NADA e alterado.
Depois: git add -A, git commit, git push.
"""
import os

P_CMAKE = "CMakeModules/GenerateSettingKeys.cmake"
P_SETTINGS_H = "src/common/settings.h"
P_SETTINGS_CPP = "src/common/settings.cpp"
P_CONFIG = "src/android/app/src/main/jni/config.cpp"
P_DEFAULT_INI = "src/android/app/src/main/jni/default_ini.h"
P_NATIVE = "src/android/app/src/main/jni/native.cpp"
P_RAST = "src/video_core/rasterizer_accelerated.cpp"
P_GLSL = "src/video_core/shader/generator/glsl_fs_shader_gen.cpp"
P_SPV = "src/video_core/shader/generator/spv_fs_shader_gen.cpp"
KT = "src/android/app/src/main/java/org/citra/citra_emu"
P_INTSETTING = KT + "/features/settings/model/IntSetting.kt"
P_SETTINGKEYS = KT + "/features/settings/SettingKeys.kt"
P_SCREENUTIL = KT + "/display/ScreenAdjustmentUtil.kt"
P_EMUFRAG = KT + "/fragments/EmulationFragment.kt"
P_NATIVEKT = KT + "/NativeCharacterLight.kt"
P_PACK = KT + "/utils/ShaderPack.kt"
P_IMPORT = KT + "/utils/ShaderImport.kt"
P_DIRINIT = KT + "/utils/DirectoryInitialization.kt"
P_BROWSER = KT + "/features/settings/ui/ShaderBrowser.kt"
P_PRESENTER = KT + "/features/settings/ui/SettingsFragmentPresenter.kt"
RES = "src/android/app/src/main/res"
P_DIALOG = RES + "/layout/dialog_color_controls.xml"
P_STR_UI_EN = RES + "/values/strings_ui_light.xml"
P_STR_UI_PT = RES + "/values-b+pt+BR/strings_ui_light.xml"
P_STR_IMP_EN = RES + "/values/strings_shader_import.xml"
P_STR_IMP_PT = RES + "/values-b+pt+BR/strings_shader_import.xml"

files = {}
novos = {}


def ler(p):
    if p not in files:
        if not os.path.exists(p):
            raise SystemExit("arquivo nao encontrado: " + p + "\n(rode dentro de ~/azahar-rf-br)")
        with open(p, encoding="utf-8") as f:
            files[p] = f.read()
    return files[p]


def troca(p, antigo, novo, marca):
    s = ler(p)
    if marca in s:
        print("ja aplicado:", p, "->", marca)
        return
    n = s.count(antigo)
    if n != 1:
        raise SystemExit(
            "%s: trecho achado %d vez(es), esperado 1:\n---\n%s\n---" % (p, n, antigo[:240])
        )
    files[p] = s.replace(antigo, novo)


def novo_arquivo(p, conteudo):
    if os.path.exists(p):
        print("ja existe:", p)
        return
    novos[p] = conteudo


# ---------------------------------------------------------------- pre-requisito
if "character_light" not in ler(P_SETTINGS_H):
    raise SystemExit("Rode primeiro o aplicar_controle_brilho.py (controle dos personagens).")

# ================================================================ 1) BALOES (ui_light)
troca(
    P_CMAKE,
    '    "character_light"\n    "pp_shader_name"',
    '    "character_light"\n    "ui_light"\n    "pp_shader_name"',
    '"ui_light"',
)
troca(
    P_SETTINGS_H,
    "    SwitchableSetting<s32, true> character_light{100, 20, 100, Keys::character_light};\n",
    "    SwitchableSetting<s32, true> character_light{100, 20, 100, Keys::character_light};\n"
    "    /// Percent of the light that overlay draws (dialogue balloons, the interface) keep\n"
    "    SwitchableSetting<s32, true> ui_light{100, 20, 100, Keys::ui_light};\n",
    "ui_light{100, 20, 100",
)
troca(
    P_SETTINGS_CPP,
    '    log_setting("Renderer_CharacterLight", values.character_light.GetValue());\n',
    '    log_setting("Renderer_CharacterLight", values.character_light.GetValue());\n'
    '    log_setting("Renderer_UiLight", values.ui_light.GetValue());\n',
    "Renderer_UiLight",
)
troca(
    P_SETTINGS_CPP,
    "    values.character_light.SetGlobal(true);\n",
    "    values.character_light.SetGlobal(true);\n    values.ui_light.SetGlobal(true);\n",
    "values.ui_light.SetGlobal",
)
troca(
    P_CONFIG,
    '    ReadSetting("Renderer", Settings::values.character_light);\n',
    '    ReadSetting("Renderer", Settings::values.character_light);\n'
    '    ReadSetting("Renderer", Settings::values.ui_light);\n',
    "Settings::values.ui_light",
)
troca(
    P_DEFAULT_INI,
    ')") DECLARE_KEY(character_light) BOOST_HANA_STRING(R"(\n\n'
    "# Whether to enable linear filtering or not",
    ')") DECLARE_KEY(character_light) BOOST_HANA_STRING(R"(\n\n'
    "# Percent of the light that overlay draws such as dialogue balloons keep (Vulkan only)\n"
    "# 20 - 100: 100 (default) is neutral\n"
    ')") DECLARE_KEY(ui_light) BOOST_HANA_STRING(R"(\n\n'
    "# Whether to enable linear filtering or not",
    "DECLARE_KEY(ui_light)",
)
troca(
    P_NATIVE,
    '    LOG_INFO(Frontend, "Character light set to {}%", value);\n}\n',
    '    LOG_INFO(Frontend, "Character light set to {}%", value);\n}\n\n'
    "void Java_org_citra_citra_1emu_NativeCharacterLight_setUiValue([[maybe_unused]] JNIEnv* env,\n"
    "                                                               [[maybe_unused]] jobject obj,\n"
    "                                                               jint value) {\n"
    "    Settings::values.ui_light = value;\n"
    '    LOG_INFO(Frontend, "Overlay light set to {}%", value);\n'
    "}\n",
    "NativeCharacterLight_setUiValue",
)

# uniforme: x = personagens (como antes), y = desenhos sem teste de profundidade
troca(
    P_RAST,
    "    // How much of the light of lit models (characters) is kept, from the in-game control\n"
    "    if (const f32 scale =\n"
    "            static_cast<f32>(Settings::values.character_light.GetValue()) / 100.f;\n"
    "        scale != fs_data.character_light.x) {\n"
    "        fs_data.character_light = Common::Vec4f{scale, scale, scale, scale};\n"
    "        fs_data_dirty = true;\n"
    "    }\n",
    "    // How much of the light of lit models (characters, x) and of overlay draws, those with no\n"
    "    // depth test (dialogue balloons and the rest of the interface, y) is kept, from the\n"
    "    // in-game controls\n"
    "    {\n"
    "        const f32 scale =\n"
    "            static_cast<f32>(Settings::values.character_light.GetValue()) / 100.f;\n"
    "        f32 overlay = 1.f;\n"
    "        if (const f32 ui = static_cast<f32>(Settings::values.ui_light.GetValue()) / 100.f;\n"
    "            ui < 1.f && regs.framebuffer.output_merger.depth_test_enable == 0 &&\n"
    "            regs.framebuffer.output_merger.depth_write_enable == 0) {\n"
    "            overlay = ui;\n"
    "        }\n"
    "        if (scale != fs_data.character_light.x || overlay != fs_data.character_light.y) {\n"
    "            fs_data.character_light = Common::Vec4f{scale, overlay, 1.f, 1.f};\n"
    "            fs_data_dirty = true;\n"
    "        }\n"
    "    }\n",
    "overlay != fs_data.character_light.y",
)
troca(
    P_GLSL,
    '        out += "color = combiner_output;\\n";',
    '        out += "color = vec4(combiner_output.rgb * character_light.y, combiner_output.a);\\n";',
    "character_light.y",
)
troca(
    P_SPV,
    "    // Write output color\n    OpStore(color_id, color);",
    "    // The light of overlay draws (dialogue balloons, the interface) kept, from the in-game\n"
    "    // control\n"
    "    const Id overlay_light{GetShaderDataMember(f32_id, ConstS32(31), ConstU32(1u))};\n"
    "    color = OpFMul(vec_ids.Get(4), color,\n"
    "                   OpCompositeConstruct(vec_ids.Get(4), overlay_light, overlay_light,\n"
    "                                        overlay_light, ConstF32(1.f)));\n\n"
    "    // Write output color\n    OpStore(color_id, color);",
    "const Id overlay_light{",
)

# Kotlin / interface
troca(
    P_SETTINGKEYS,
    "    external fun character_light(): String\n",
    "    external fun character_light(): String\n    external fun ui_light(): String\n",
    "external fun ui_light()",
)
troca(
    P_INTSETTING,
    "    CHARACTER_LIGHT(SettingKeys.character_light(), CitraSettings.SECTION_RENDERER, 100),\n",
    "    CHARACTER_LIGHT(SettingKeys.character_light(), CitraSettings.SECTION_RENDERER, 100),\n"
    "    UI_LIGHT(SettingKeys.ui_light(), CitraSettings.SECTION_RENDERER, 100),\n",
    "UI_LIGHT(",
)
troca(
    P_NATIVEKT,
    "    external fun setValue(value: Int)\n",
    "    external fun setValue(value: Int)\n\n"
    "    /** How much of the light of overlay draws (dialogue balloons) is kept, 20 to 100. */\n"
    "    external fun setUiValue(value: Int)\n",
    "external fun setUiValue",
)
troca(
    P_SCREENUTIL,
    "        SettingsFile.saveSetting(IntSetting.CHARACTER_LIGHT, settings)\n    }\n",
    "        SettingsFile.saveSetting(IntSetting.CHARACTER_LIGHT, settings)\n"
    "        SettingsFile.saveSetting(IntSetting.UI_LIGHT, settings)\n    }\n",
    "saveSetting(IntSetting.UI_LIGHT",
)
troca(
    P_SCREENUTIL,
    "        NativeCharacterLight.setValue(value)\n    }\n",
    "        NativeCharacterLight.setValue(value)\n    }\n"
    "\n"
    "    /**\n"
    "     * Shows the next frames with this share of the light of overlay draws (dialogue balloons),\n"
    "     * 20 to 100, without storing it: that is for [saveColorControls].\n"
    "     */\n"
    "    fun changeUiLight(value: Int) {\n"
    "        CitraSettings.activeSettings.setByCurrentState(IntSetting.UI_LIGHT, value)\n"
    "        NativeCharacterLight.setUiValue(value)\n"
    "    }\n",
    "fun changeUiLight(",
)
troca(
    P_EMUFRAG,
    "                screenAdjustmentUtil.changeCharacterLight(newValue.toInt())\n            }\n",
    "                screenAdjustmentUtil.changeCharacterLight(newValue.toInt())\n            }\n"
    "            sliderUiLight.value = activeSettings\n"
    "                .get(IntSetting.UI_LIGHT)\n"
    "                .toFloat()\n"
    "                .coerceIn(20f, 100f)\n"
    "            textUiLight.text = getString(\n"
    "                R.string.ui_light_value,\n"
    "                getString(R.string.ui_light),\n"
    "                sliderUiLight.value.toInt()\n"
    "            )\n"
    "            sliderUiLight.addOnChangeListener { _, newValue, _ ->\n"
    "                changed = true\n"
    "                textUiLight.text = getString(\n"
    "                    R.string.ui_light_value,\n"
    "                    getString(R.string.ui_light),\n"
    "                    newValue.toInt()\n"
    "                )\n"
    "                screenAdjustmentUtil.changeUiLight(newValue.toInt())\n"
    "            }\n",
    "sliderUiLight.addOnChangeListener",
)
troca(
    P_EMUFRAG,
    "                sliderCharacterLight.value = 100f\n",
    "                sliderCharacterLight.value = 100f\n                sliderUiLight.value = 100f\n",
    "sliderUiLight.value = 100f",
)
troca(
    P_DIALOG,
    '            android:valueFrom="20"\n'
    '            android:valueTo="100" />\n'
    "\n"
    "        <com.google.android.material.button.MaterialButton",
    '            android:valueFrom="20"\n'
    '            android:valueTo="100" />\n'
    "\n"
    "        <TextView\n"
    '            android:id="@+id/text_ui_light"\n'
    '            android:layout_width="match_parent"\n'
    '            android:layout_height="wrap_content"\n'
    '            android:layout_marginTop="@dimen/spacing_med"\n'
    '            tools:text="dialogue balloon brightness: 100" />\n'
    "\n"
    "        <com.google.android.material.slider.Slider\n"
    '            android:id="@+id/slider_ui_light"\n'
    '            android:layout_width="match_parent"\n'
    '            android:layout_height="wrap_content"\n'
    '            android:contentDescription="@string/ui_light"\n'
    '            android:stepSize="1"\n'
    '            android:valueFrom="20"\n'
    '            android:valueTo="100" />\n'
    "\n"
    "        <com.google.android.material.button.MaterialButton",
    "slider_ui_light",
)
novo_arquivo(
    P_STR_UI_EN,
    '<?xml version="1.0" encoding="utf-8"?>\n'
    "<resources>\n"
    '    <string name="ui_light">Dialogue balloon brightness</string>\n'
    '    <string name="ui_light_value">%1$s: %2$d%%</string>\n'
    "</resources>\n",
)
novo_arquivo(
    P_STR_UI_PT,
    '<?xml version="1.0" encoding="utf-8"?>\n'
    "<resources>\n"
    '    <string name="ui_light">Brilho dos balões de conversa</string>\n'
    '    <string name="ui_light_value">%1$s: %2$d%%</string>\n'
    "</resources>\n",
)

# ================================================================ 2) IMPORTAR SHADER
troca(
    P_PACK,
    "import org.citra.citra_emu.CitraApplication\n",
    "import org.citra.citra_emu.CitraApplication\nimport org.citra.citra_emu.NativeLibrary\n",
    "import org.citra.citra_emu.NativeLibrary",
)
troca(
    P_PACK,
    "    /** Where the pack is: its folders (crt, handheld, ...) are in it */\n"
    "    val folder: File\n"
    "        get() {\n"
    "            val context = CitraApplication.appContext\n"
    '            return File(context.getExternalFilesDir(null) ?: context.filesDir, "shaders/slang")\n'
    "        }\n",
    "    /** Where the pack was kept before: the app's own files folder */\n"
    "    private val oldFolder: File\n"
    "        get() {\n"
    "            val context = CitraApplication.appContext\n"
    '            return File(context.getExternalFilesDir(null) ?: context.filesDir, "shaders/slang")\n'
    "        }\n"
    "\n"
    '    /** The "pos-processamento" folder of the Azahar folder, where raw file access reaches it */\n'
    "    val postProcessingFolder: File?\n"
    "        get() = DirectoryInitialization.userRootRawDir()?.let { File(it, FOLDER_NAME) }\n"
    "\n"
    "    /** Where the pack is: its folders (crt, handheld, ...) are in it */\n"
    "    val folder: File\n"
    '        get() = postProcessingFolder?.let { File(it, "slang") } ?: oldFolder\n'
    "\n"
    "    /** What the person imported: a download of the pack leaves it alone */\n"
    "    val importFolder: File\n"
    "        get() = File(folder, IMPORTED)\n",
    "val postProcessingFolder: File?",
)
troca(
    P_PACK,
    "    val isDownloaded: Boolean\n"
    "        get() = folder.isDirectory && !folder.list().isNullOrEmpty()\n",
    "    val isDownloaded: Boolean\n"
    "        get() = folder.isDirectory && folder.list().orEmpty().any { it != IMPORTED }\n"
    "\n"
    "    /**\n"
    '     * Makes the "pos-processamento" folder of the Azahar folder (where raw file access reaches\n'
    "     * it) and moves the pack there from where it was kept before. To be called when the\n"
    "     * directories are set up.\n"
    "     */\n"
    "    fun prepareFolders() {\n"
    "        try {\n"
    "            val base = postProcessingFolder ?: return\n"
    "            val target = folder\n"
    "            val old = oldFolder\n"
    "            if (old.isDirectory && !old.list().isNullOrEmpty() &&\n"
    "                target.list().orEmpty().none { it != IMPORTED }\n"
    "            ) {\n"
    "                val kept = File(target, IMPORTED)\n"
    "                val staging = File(base, \"slang.moving\")\n"
    "                staging.deleteRecursively()\n"
    "                base.mkdirs()\n"
    "                if (!old.renameTo(staging)) {\n"
    "                    old.copyRecursively(staging, overwrite = true)\n"
    "                    old.deleteRecursively()\n"
    "                }\n"
    "                if (kept.isDirectory) {\n"
    "                    kept.renameTo(File(staging, IMPORTED))\n"
    "                }\n"
    "                target.deleteRecursively()\n"
    "                staging.renameTo(target)\n"
    "            }\n"
    "            importFolder.mkdirs()\n"
    "            val readme = File(base, \"LEIAME.txt\")\n"
    "            if (!readme.exists()) {\n"
    "                readme.writeText(\n"
    '                    "slang/            pacote de shaders do libretro (baixado pelo app)\\n" +\n'
    '                        "slang/importados/ presets .slangp/.slang e .zip que voce importou\\n" +\n'
    '                        "Shaders .glsl importados ficam na pasta shaders, ao lado desta.\\n"\n'
    "                )\n"
    "            }\n"
    "        } catch (e: Exception) {\n"
    '            Log.error("[ShaderPack] could not prepare the folders: " + e.message)\n'
    "        }\n"
    "    }\n"
    "\n"
    "    /** The list of presets is made again the next time it is asked for */\n"
    "    fun forgetIndex() {\n"
    "        File(folder, INDEX).delete()\n"
    "        NativeLibrary.setShaderPresetFolder(folder.path)\n"
    "    }\n",
    "fun prepareFolders()",
)
troca(
    P_PACK,
    '    private const val INDEX = "presets.txt"\n',
    '    private const val INDEX = "presets.txt"\n'
    '    private const val FOLDER_NAME = "pos-processamento"\n'
    '    private const val IMPORTED = "importados"\n',
    'private const val FOLDER_NAME',
)
troca(
    P_PACK,
    "            target.deleteRecursively()\n"
    "            if (!staging.renameTo(target)) {\n"
    '                throw IOException("the pack could not be put in place")\n'
    "            }\n",
    "            // What the person imported stays through an update of the pack\n"
    "            val imported = File(target, IMPORTED)\n"
    "            if (imported.isDirectory) {\n"
    "                imported.renameTo(File(staging, IMPORTED))\n"
    "            }\n"
    "            target.deleteRecursively()\n"
    "            if (!staging.renameTo(target)) {\n"
    '                throw IOException("the pack could not be put in place")\n'
    "            }\n"
    "            // (The list of presets is made again, with the imported ones in it)\n"
    "            forgetIndex()\n",
    "            forgetIndex()\n",
)
novo_arquivo(
    P_IMPORT,
    "// Copyright 2026 Azahar Emulator Project\n"
    "// Licensed under GPLv3 or any later version\n"
    "// Refer to the LICENSE.txt file included.\n"
    "\n"
    "package org.citra.citra_emu.utils\n"
    "\n"
    "import android.content.Context\n"
    "import android.net.Uri\n"
    "import android.provider.OpenableColumns\n"
    "import java.io.BufferedInputStream\n"
    "import java.io.File\n"
    "import java.io.FileOutputStream\n"
    "import java.io.IOException\n"
    "import java.util.zip.ZipInputStream\n"
    "import org.citra.citra_emu.R\n"
    "\n"
    "/**\n"
    " * Brings a shader the person picked into the Azahar folder: a .glsl file goes to the \"shaders\"\n"
    " * folder (listed as the user's own shaders), RetroArch presets (.slangp, .slang or a .zip of\n"
    " * them with the shaders they use) to \"importados\" in the pack's folder, which a download of the\n"
    " * pack leaves alone.\n"
    " */\n"
    "object ShaderImport {\n"
    "    /** Imports the file at [uri] and returns what to tell the person; throws if it cannot. */\n"
    "    fun importFile(context: Context, uri: Uri): String {\n"
    "        val name = displayName(context, uri)\n"
    "        val lower = name.lowercase()\n"
    "        when {\n"
    "            lower.endsWith(\".glsl\") -> {\n"
    "                val root = DirectoryInitialization.userRootRawDir()\n"
    "                    ?: throw IOException(context.getString(R.string.shader_import_no_access))\n"
    "                val folder = File(root, \"shaders\")\n"
    "                folder.mkdirs()\n"
    "                copy(context, uri, File(folder, name))\n"
    "            }\n"
    "\n"
    "            lower.endsWith(\".slangp\") || lower.endsWith(\".slang\") -> {\n"
    "                val folder = ShaderPack.importFolder\n"
    "                folder.mkdirs()\n"
    "                copy(context, uri, File(folder, name))\n"
    "                ShaderPack.forgetIndex()\n"
    "            }\n"
    "\n"
    "            lower.endsWith(\".zip\") -> {\n"
    "                unzip(context, uri, File(ShaderPack.importFolder, name.dropLast(4)))\n"
    "                ShaderPack.forgetIndex()\n"
    "            }\n"
    "\n"
    "            else -> throw IOException(\n"
    "                context.getString(R.string.shader_import_unsupported, name)\n"
    "            )\n"
    "        }\n"
    "        return context.getString(R.string.shader_import_done, name)\n"
    "    }\n"
    "\n"
    "    private fun displayName(context: Context, uri: Uri): String {\n"
    "        var name: String? = null\n"
    "        context.contentResolver.query(\n"
    "            uri,\n"
    "            arrayOf(OpenableColumns.DISPLAY_NAME),\n"
    "            null,\n"
    "            null,\n"
    "            null\n"
    "        )?.use {\n"
    "            if (it.moveToFirst()) {\n"
    "                name = it.getString(0)\n"
    "            }\n"
    "        }\n"
    "        val picked = name ?: uri.lastPathSegment ?: \"shader\"\n"
    "        return File(picked).name.ifEmpty { \"shader\" }\n"
    "    }\n"
    "\n"
    "    private fun copy(context: Context, uri: Uri, target: File) {\n"
    "        val input = context.contentResolver.openInputStream(uri)\n"
    "            ?: throw IOException(\"the file could not be opened\")\n"
    "        input.use { source ->\n"
    "            FileOutputStream(target).use { output -> source.copyTo(output) }\n"
    "        }\n"
    "    }\n"
    "\n"
    "    private fun unzip(context: Context, uri: Uri, folder: File) {\n"
    "        val input = context.contentResolver.openInputStream(uri)\n"
    "            ?: throw IOException(\"the file could not be opened\")\n"
    "        folder.deleteRecursively()\n"
    "        folder.mkdirs()\n"
    "        val base = folder.canonicalPath + File.separator\n"
    "        try {\n"
    "            ZipInputStream(BufferedInputStream(input)).use { entries ->\n"
    "                var entry = entries.nextEntry\n"
    "                while (entry != null) {\n"
    "                    val file = File(folder, entry.name).canonicalFile\n"
    "                    // (Nothing written outside the folder, whatever the names in the zip)\n"
    "                    if (!file.path.startsWith(base)) {\n"
    "                        throw IOException(\"the zip has a file outside its folder: ${entry.name}\")\n"
    "                    }\n"
    "                    if (entry.isDirectory) {\n"
    "                        file.mkdirs()\n"
    "                    } else {\n"
    "                        file.parentFile?.mkdirs()\n"
    "                        FileOutputStream(file).use { entries.copyTo(it) }\n"
    "                    }\n"
    "                    entry = entries.nextEntry\n"
    "                }\n"
    "            }\n"
    "        } catch (e: Exception) {\n"
    "            folder.deleteRecursively()\n"
    "            throw e\n"
    "        }\n"
    "    }\n"
    "}\n",
)
troca(
    P_DIRINIT,
    "                    NativeLibrary.setShaderPresetFolder(ShaderPack.folder.path)",
    "                    ShaderPack.prepareFolders()\n"
    "                    NativeLibrary.setShaderPresetFolder(ShaderPack.folder.path)",
    "ShaderPack.prepareFolders()",
)
troca(
    P_BROWSER,
    "        class Download(label: String) : Entry(label)\n    }\n",
    "        class Download(label: String) : Entry(label)\n"
    "        class Import(label: String) : Entry(label)\n    }\n",
    "class Import(label: String)",
)
troca(
    P_BROWSER,
    "    private val onDownload: () -> Unit\n) {",
    "    private val onDownload: () -> Unit,\n    private val onImport: () -> Unit\n) {",
    "private val onImport",
)
troca(
    P_BROWSER,
    "                is Entry.Download -> {\n"
    "                    dialog.dismiss()\n"
    "                    onDownload()\n"
    "                }\n",
    "                is Entry.Download -> {\n"
    "                    dialog.dismiss()\n"
    "                    onDownload()\n"
    "                }\n"
    "\n"
    "                is Entry.Import -> {\n"
    "                    dialog.dismiss()\n"
    "                    onImport()\n"
    "                }\n",
    "is Entry.Import ->",
)
troca(
    P_BROWSER,
    "    private fun top(): List<Entry> = buildList {\n        if (presets != null) {",
    "    private fun top(): List<Entry> = buildList {\n"
    "        add(Entry.Import(context.getString(R.string.shader_import_item)))\n"
    "        if (presets != null) {",
    "Entry.Import(context.getString",
)
troca(
    P_PRESENTER,
    "import androidx.annotation.StringRes\n",
    "import android.widget.Toast\n"
    "import androidx.activity.result.ActivityResultLauncher\n"
    "import androidx.activity.result.contract.ActivityResultContracts\n"
    "import androidx.annotation.StringRes\n",
    "import androidx.activity.result.ActivityResultLauncher",
)
troca(
    P_PRESENTER,
    "import org.citra.citra_emu.utils.ShaderPack\n",
    "import org.citra.citra_emu.utils.ShaderImport\nimport org.citra.citra_emu.utils.ShaderPack\n",
    "import org.citra.citra_emu.utils.ShaderImport",
)
troca(
    P_PRESENTER,
    "                onDownload = { confirmShaderPackDownload() }\n            ).show()",
    "                onDownload = { confirmShaderPackDownload() },\n"
    "                onImport = { importShader() }\n            ).show()",
    "onImport = { importShader() }",
)
troca(
    P_PRESENTER,
    "    /** Asks before downloading libretro's shader pack (or its newest one), then opens it */",
    "    /**\n"
    "     * Lets the person pick a shader file, brings it into the Azahar folder (see\n"
    "     * [ShaderImport]) and opens the browser again\n"
    "     */\n"
    "    private fun importShader() {\n"
    "        val activity = settingsActivity\n"
    "        val holder = arrayOfNulls<ActivityResultLauncher<Array<String>>>(1)\n"
    "        val launcher = activity.activityResultRegistry.register(\n"
    '            "import_shader_" + System.nanoTime(),\n'
    "            ActivityResultContracts.OpenDocument()\n"
    "        ) { uri ->\n"
    "            holder[0]?.unregister()\n"
    "            if (uri == null) {\n"
    "                openShaderBrowser()\n"
    "            } else {\n"
    "                activity.lifecycleScope.launch {\n"
    "                    val result = withContext(Dispatchers.IO) {\n"
    "                        runCatching { ShaderImport.importFile(activity, uri) }\n"
    "                    }\n"
    "                    result.onSuccess { message ->\n"
    "                        Toast.makeText(activity, message, Toast.LENGTH_LONG).show()\n"
    "                        fragmentView.loadSettingsList()\n"
    "                        openShaderBrowser()\n"
    "                    }\n"
    "                    result.onFailure { error ->\n"
    "                        MaterialAlertDialogBuilder(activity)\n"
    "                            .setTitle(R.string.shader_import_failed)\n"
    "                            .setMessage(error.message ?: error.toString())\n"
    "                            .setPositiveButton(android.R.string.ok, null)\n"
    "                            .show()\n"
    "                    }\n"
    "                }\n"
    "            }\n"
    "        }\n"
    "        holder[0] = launcher\n"
    '        launcher.launch(arrayOf("*/*"))\n'
    "    }\n"
    "\n"
    "    /** Asks before downloading libretro's shader pack (or its newest one), then opens it */",
    "private fun importShader()",
)
novo_arquivo(
    P_STR_IMP_EN,
    '<?xml version="1.0" encoding="utf-8"?>\n'
    "<resources>\n"
    '    <string name="shader_import_item">Import shader…</string>\n'
    '    <string name="shader_import_done">Imported: %1$s</string>\n'
    '    <string name="shader_import_failed">Could not import</string>\n'
    '    <string name="shader_import_no_access">To import a .glsl shader, allow Azahar to access '
    "all files (Settings, Apps, Azahar, Permissions, Files).</string>\n"
    '    <string name="shader_import_unsupported">%1$s is not a shader file. Use .glsl, .slangp, '
    ".slang or a .zip of presets.</string>\n"
    "</resources>\n",
)
novo_arquivo(
    P_STR_IMP_PT,
    '<?xml version="1.0" encoding="utf-8"?>\n'
    "<resources>\n"
    '    <string name="shader_import_item">Importar shader…</string>\n'
    '    <string name="shader_import_done">Importado: %1$s</string>\n'
    '    <string name="shader_import_failed">Não foi possível importar</string>\n'
    '    <string name="shader_import_no_access">Para importar um shader .glsl, permita que o '
    "Azahar acesse todos os arquivos (Configurações, Apps, Azahar, Permissões, Arquivos)."
    "</string>\n"
    '    <string name="shader_import_unsupported">%1$s não é um arquivo de shader. Use .glsl, '
    ".slangp, .slang ou um .zip de presets.</string>\n"
    "</resources>\n",
)

# ---------------------------------------------------------------- grava tudo
for p, s in files.items():
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)
for p, s in novos.items():
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)
print("ok: %d arquivos alterados, %d criados" % (len(files), len(novos)))
print("Agora: git add -A && git commit -m 'Baloes de conversa e importar shader' && git push")
