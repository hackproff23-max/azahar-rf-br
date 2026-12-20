// Copyright 2026 Azahar Emulator Project
// Licensed under GPLv3 or any later version
// Refer to the LICENSE.txt file included.

package org.citra.citra_emu.utils

import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream
import org.citra.citra_emu.CitraApplication
import org.citra.citra_emu.NativeLibrary

/**
 * libretro's pack of RetroArch shaders (the "slang" ones, which the Vulkan renderer runs with
 * librashader): downloaded on request into the app's own files folder, which the native side reads
 * with plain file access (the user folder is reached through the storage framework).
 */
object ShaderPack {
    const val URL = "https://buildbot.libretro.com/assets/frontend/shaders_slang.zip"

    /** Where the pack was kept before: the app's own files folder */
    private val oldFolder: File
        get() {
            val context = CitraApplication.appContext
            return File(context.getExternalFilesDir(null) ?: context.filesDir, "shaders/slang")
        }

    /** The "pos-processamento" folder of the Azahar folder, where raw file access reaches it */
    val postProcessingFolder: File?
        get() = DirectoryInitialization.userRootRawDir()?.let { File(it, FOLDER_NAME) }

    /**
     * Where the pack is: its folders (crt, handheld, ...) are in it. The one in the Azahar
     * folder where that can be written to, else the app's own folder (which always can).
     */
    val folder: File
        get() = postProcessingFolder?.takeIf { canWriteTo(it) }?.let { File(it, "slang") }
            ?: oldFolder

    private fun canWriteTo(dir: File): Boolean = try {
        (dir.isDirectory || dir.mkdirs()) && dir.canWrite()
    } catch (_: Exception) {
        false
    }

    /** What the person imported: a download of the pack leaves it alone */
    val importFolder: File
        get() = File(folder, IMPORTED)

    val isDownloaded: Boolean
        get() = hasPack(folder)

    /** The pack is there when it has a folder of its own (crt, handheld, ...): the index does not count */
    private fun hasPack(dir: File): Boolean =
        dir.listFiles().orEmpty().any { it.isDirectory && it.name != IMPORTED }

    /**
     * Makes the "pos-processamento" folder of the Azahar folder (where raw file access reaches
     * it) and moves the pack there from where it was kept before. To be called when the
     * directories are set up.
     */
    fun prepareFolders() {
        try {
            val base = postProcessingFolder ?: return
            if (!canWriteTo(base)) {
                Log.warning("[ShaderPack] " + base.path + " cannot be written to, using the app folder")
                return
            }
            val target = folder
            val old = oldFolder
            if (old.isDirectory && !old.list().isNullOrEmpty() &&
                !hasPack(target)
            ) {
                val kept = File(target, IMPORTED)
                val staging = File(base, "slang.moving")
                staging.deleteRecursively()
                base.mkdirs()
                if (!old.renameTo(staging)) {
                    old.copyRecursively(staging, overwrite = true)
                    old.deleteRecursively()
                }
                if (kept.isDirectory) {
                    kept.renameTo(File(staging, IMPORTED))
                }
                target.deleteRecursively()
                staging.renameTo(target)
            }
            importFolder.mkdirs()
            val readme = File(base, "LEIAME.txt")
            if (!readme.exists()) {
                readme.writeText(
                    "slang/            pacote de shaders do libretro (baixado pelo app)\n" +
                        "slang/importados/ presets .slangp/.slang e .zip que voce importou\n" +
                        "Shaders .glsl importados ficam na pasta shaders, ao lado desta.\n"
                )
            }
        } catch (e: Exception) {
            Log.error("[ShaderPack] could not prepare the folders: " + e.message)
        }
    }

    /** The list of presets is made again the next time it is asked for */
    fun forgetIndex() {
        File(folder, INDEX).delete()
        NativeLibrary.setShaderPresetFolder(folder.path)
    }

    private const val PRESET_EXTENSION = ".slangp"
    private const val INDEX = "presets.txt"
    private const val FOLDER_NAME = "pos-processamento"
    private const val IMPORTED = "importados"

    /**
     * The presets in the pack, as paths in it ("handheld/lcd-grid-v2.slangp"), sorted. From the
     * index written when the pack was unpacked; a pack without one is gone through once for it.
     */
    fun presets(): List<String> {
        val index = File(folder, INDEX)
        if (index.isFile && index.length() > 0) {
            val listed = index.readLines().filter { it.isNotBlank() }
            // (A preset that was deleted from the folder is no longer listed)
            val existing = listed.filter { File(folder, it).isFile }
            if (existing.size != listed.size) {
                try {
                    index.writeText(existing.joinToString("\n"))
                } catch (_: IOException) {
                }
            }
            return existing
        }
        val root = folder
        val found = root.walkTopDown()
            .filter { it.isFile && it.name.endsWith(PRESET_EXTENSION, ignoreCase = true) }
            .map { it.relativeTo(root).invariantSeparatorsPath }
            .sortedBy { it.lowercase() }
            .toList()
        if (found.isNotEmpty()) {
            try {
                index.writeText(found.joinToString("\n"))
            } catch (_: IOException) {
            }
        }
        return found
    }

    class Cancelled : IOException("cancelled")

    /**
     * Downloads the pack and puts it in place of the one there was, which stays as it was if this
     * fails or is cancelled. To be called on a background thread. [progress] gets the bytes so far
     * and the total (-1 where not known) while downloading, and (-1, -1) while unpacking.
     */
    fun download(progress: (Long, Long) -> Unit, cancelled: () -> Boolean) {
        val context = CitraApplication.appContext
        val zip = File(context.cacheDir, "shaders_slang.zip")
        try {
            val connection = URL(URL).openConnection() as HttpURLConnection
            connection.connectTimeout = 15000
            connection.readTimeout = 30000
            try {
                if (connection.responseCode != HttpURLConnection.HTTP_OK) {
                    throw IOException("the server answered ${connection.responseCode}")
                }
                val total = connection.contentLengthLong
                connection.inputStream.use { input ->
                    FileOutputStream(zip).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var done = 0L
                        while (true) {
                            if (cancelled()) {
                                throw Cancelled()
                            }
                            val read = input.read(buffer)
                            if (read < 0) {
                                break
                            }
                            output.write(buffer, 0, read)
                            done += read
                            progress(done, total)
                        }
                    }
                }
            } finally {
                connection.disconnect()
            }

            // Unpacked beside the pack there is, then put in its place
            progress(-1, -1)
            val target = folder
            val staging = File(target.parentFile, "slang.new")
            staging.deleteRecursively()
            if (!staging.mkdirs() && !staging.isDirectory) {
                throw IOException("could not create ${staging.path}")
            }
            // (Names are only normalised, not resolved: a path of the storage can be a link)
            val stagingPath = staging.normalize().path + File.separator
            val presets = mutableListOf<String>()
            var skipped = 0
            var firstFailure: String? = null
            try {
                ZipInputStream(BufferedInputStream(FileInputStream(zip))).use { entries ->
                    var entry = entries.nextEntry
                    while (entry != null) {
                        if (cancelled()) {
                            throw Cancelled()
                        }
                        val file = File(staging, entry.name.replace('\\', '/')).normalize()
                        // (Nothing written outside the folder, whatever the names in the zip)
                        if (!file.path.startsWith(stagingPath)) {
                            throw IOException(
                                "the pack has a file outside its folder: ${entry.name}"
                            )
                        }
                        try {
                            if (entry.isDirectory) {
                                file.mkdirs()
                            } else {
                                file.parentFile?.mkdirs()
                                FileOutputStream(file).use { entries.copyTo(it) }
                                if (file.name.endsWith(PRESET_EXTENSION, ignoreCase = true)) {
                                    presets += file.relativeTo(staging).invariantSeparatorsPath
                                }
                            }
                        } catch (e: IOException) {
                            // (One file the storage refuses, a name it does not take, say, does
                            // not stop the rest: only the presets using it will not load)
                            skipped++
                            if (firstFailure == null) {
                                firstFailure = "${entry.name}: ${e.message}"
                            }
                            file.delete()
                        }
                        entry = entries.nextEntry
                    }
                }
                if (skipped > 0) {
                    Log.warning("[ShaderPack] $skipped files could not be unpacked, first: $firstFailure")
                }
                if (presets.isEmpty()) {
                    throw IOException(
                        "nothing could be unpacked into ${staging.path}" +
                            (firstFailure?.let { " ($it)" } ?: "")
                    )
                }
                File(staging, INDEX).writeText(
                    presets.sortedBy { it.lowercase() }.joinToString("\n")
                )
            } catch (e: Exception) {
                staging.deleteRecursively()
                if (e !is Cancelled) {
                    Log.error("[ShaderPack] unpacking failed: " + e.message)
                }
                throw e
            }
            // What the person imported stays through an update of the pack
            val imported = File(target, IMPORTED)
            if (imported.isDirectory) {
                imported.renameTo(File(staging, IMPORTED))
            }
            target.deleteRecursively()
            if (!staging.renameTo(target)) {
                // (Some storage does not rename a folder with that many files: copied then)
                val copied = try {
                    target.deleteRecursively()
                    staging.copyRecursively(target, overwrite = true)
                } catch (_: Exception) {
                    false
                }
                if (!copied) {
                    // (The unpacked files stay in slang.new, nothing more is lost)
                    Log.error("[ShaderPack] could not put ${staging.path} in place as ${target.path}")
                    throw IOException("the pack could not be put in place at ${target.path}")
                }
                staging.deleteRecursively()
            }
            // (The list of presets is made again, with the imported ones in it)
            forgetIndex()
        } finally {
            zip.delete()
        }
    }
}
