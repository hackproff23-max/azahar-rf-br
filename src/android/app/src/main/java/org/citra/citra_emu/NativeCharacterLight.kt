// Licensed under GPLv3 or any later version

package org.citra.citra_emu

@Suppress("KotlinJniMissingFunction")
object NativeCharacterLight {
    /** How much of the light of lit models (characters) is kept, 20 to 100. */
    external fun setValue(value: Int)

    /** How much of the light of overlay draws (dialogue balloons) is kept, 20 to 100. */
    external fun setUiValue(value: Int)
}
