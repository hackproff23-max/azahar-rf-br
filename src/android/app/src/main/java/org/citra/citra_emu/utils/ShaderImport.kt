// Copyright 2026 Azahar Emulator Project
// Licensed under GPLv3 or any later version
// Refer to the LICENSE.txt file included.

package org.citra.citra_emu.utils

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.documentfile.provider.DocumentFile
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.zip.ZipInputStream
import org.citra.citra_emu.R

/**
 * Brings a shader the person picked into the Azahar folder: a .glsl file goes to the "shaders"
 * folder (listed as the user's own shaders), RetroArch presets (.slangp, .slang or a .zip of
 * them with the shaders they use) to "importados" in the pack's folder, which a download of the
 * pack leaves alone.
 */
object ShaderImport {
    /** Imports the file at [uri] and returns what to tell the person; throws if it cannot. */
    fun importFile(context: Context, uri: Uri): String {
        val name = displayName(context, uri)
        val lower = name.lowercase()
        when {
            lower.endsWith(".glsl") -> {
                val root = DirectoryInitialization.userRootRawDir()
                if (root != null) {
                    val folder = File(root, "shaders")
                    folder.mkdirs()
                    copy(context, uri, File(folder, name))
                } else {
                    // (No access to all files: through the storage framework, into the
                    // folder the person gave the app)
                    copyToTree(context, uri, "shaders", name)
                }
            }

            lower.endsWith(".slangp") || lower.endsWith(".slang") -> {
                val folder = ShaderPack.importFolder
                folder.mkdirs()
                copy(context, uri, File(folder, name))
                ShaderPack.forgetIndex()
            }

            lower.endsWith(".zip") -> {
                unzip(context, uri, File(ShaderPack.importFolder, name.dropLast(4)))
                ShaderPack.forgetIndex()
            }

            else -> throw IOException(
                context.getString(R.string.shader_import_unsupported, name)
            )
        }
        return context.getString(R.string.shader_import_done, name)
    }

    /** Deletes the .glsl shader called [name] from the shaders folder; whether it is gone. */
    fun deleteShader(context: Context, name: String): Boolean {
        val root = DirectoryInitialization.userRootRawDir()
        if (root != null) {
            val files = File(root, "shaders").listFiles { f ->
                f.isFile && f.name.endsWith(".glsl", ignoreCase = true) &&
                    f.name.dropLast(5) == name
            }.orEmpty()
            return files.isNotEmpty() && files.all { it.delete() }
        }
        val userPath = DirectoryInitialization.userPath
        if (userPath.isNullOrEmpty()) {
            return false
        }
        val tree = DocumentFile.fromTreeUri(context, Uri.parse(userPath)) ?: return false
        val folder = tree.findFile("shaders")?.takeIf { it.isDirectory } ?: return false
        val files = folder.listFiles().filter {
            val n = it.name.orEmpty()
            it.isFile && n.endsWith(".glsl", ignoreCase = true) && n.dropLast(5) == name
        }
        return files.isNotEmpty() && files.all { it.delete() }
    }

    private fun displayName(context: Context, uri: Uri): String {
        var name: String? = null
        context.contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME),
            null,
            null,
            null
        )?.use {
            if (it.moveToFirst()) {
                name = it.getString(0)
            }
        }
        val picked = name ?: uri.lastPathSegment ?: "shader"
        return File(picked).name.ifEmpty { "shader" }
    }

    private fun copyToTree(context: Context, uri: Uri, folderName: String, name: String) {
        val userPath = DirectoryInitialization.userPath
        if (userPath.isNullOrEmpty()) {
            throw IOException(context.getString(R.string.shader_import_no_access))
        }
        val root = DocumentFile.fromTreeUri(context, Uri.parse(userPath))
            ?: throw IOException(context.getString(R.string.shader_import_no_access))
        val folder = root.findFile(folderName)?.takeIf { it.isDirectory }
            ?: root.createDirectory(folderName)
            ?: throw IOException(context.getString(R.string.shader_import_no_access))
        folder.findFile(name)?.delete()
        // (A type of no kind, so that the name is kept as it is)
        val file = folder.createFile("application/octet-stream", name)
            ?: throw IOException(context.getString(R.string.shader_import_no_access))
        val input = context.contentResolver.openInputStream(uri)
            ?: throw IOException("the file could not be opened")
        input.use { source ->
            (context.contentResolver.openOutputStream(file.uri, "wt")
                ?: throw IOException("the folder could not be written to")).use { output ->
                source.copyTo(output)
            }
        }
    }

    private fun copy(context: Context, uri: Uri, target: File) {
        val input = context.contentResolver.openInputStream(uri)
            ?: throw IOException("the file could not be opened")
        input.use { source ->
            FileOutputStream(target).use { output -> source.copyTo(output) }
        }
    }

    private fun unzip(context: Context, uri: Uri, folder: File) {
        val input = context.contentResolver.openInputStream(uri)
            ?: throw IOException("the file could not be opened")
        folder.deleteRecursively()
        folder.mkdirs()
        val base = folder.canonicalPath + File.separator
        try {
            ZipInputStream(BufferedInputStream(input)).use { entries ->
                var entry = entries.nextEntry
                while (entry != null) {
                    val file = File(folder, entry.name).canonicalFile
                    // (Nothing written outside the folder, whatever the names in the zip)
                    if (!file.path.startsWith(base)) {
                        throw IOException("the zip has a file outside its folder: ${entry.name}")
                    }
                    if (entry.isDirectory) {
                        file.mkdirs()
                    } else {
                        file.parentFile?.mkdirs()
                        FileOutputStream(file).use { entries.copyTo(it) }
                    }
                    entry = entries.nextEntry
                }
            }
        } catch (e: Exception) {
            folder.deleteRecursively()
            throw e
        }
    }
}
