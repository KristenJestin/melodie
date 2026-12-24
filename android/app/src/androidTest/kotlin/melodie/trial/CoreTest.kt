package melodie.trial

import android.os.Build
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import melodie.core.CopyException
import melodie.core.LocalCopy
import melodie.core.mix
import melodie.core.openCopy
import melodie.core.search
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** The core, called from Kotlin in the process of the application, on 40,000 invented tracks. */
@RunWith(AndroidJUnit4::class)
class CoreTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val folder = File(instrumentation.targetContext.cacheDir, "copy")

    @Before
    fun giveTheCopy() {
        val file = File(folder, "melodie/library.db")
        file.parentFile!!.mkdirs()
        instrumentation.context.assets.open("library.db").use { from ->
            file.outputStream().use { from.copyTo(it) }
        }
    }

    @After
    fun forgetTheCopy() {
        folder.deleteRecursively()
    }

    private fun <T> onTheCopy(work: (LocalCopy) -> T): T = openCopy(folder.path).use(work)

    @Test
    fun anInventedTrackIsFoundByItsTitleWithoutItsAccents() {
        val found = onTheCopy { search(it, "foret brulee a noel") }
        assertEquals(listOf("track" to "Forêt brûlée à Noël"), found.map { it.kind to it.name })
    }

    @Test
    fun aMixHasTheSizeAskedForAndNoTrackTwice() {
        val tracks = onTheCopy { mix(it, 50u) }
        assertEquals(50, tracks.size)
        assertEquals(50, tracks.distinctBy { it.id }.size)
    }

    @Test
    fun aFolderWithoutACopyIsSaidSo() {
        assertThrows(CopyException.Missing::class.java) { openCopy("${folder.path}/nowhere") }
    }

    /** The figures of docs/android-trial.md. No limit here: the emulator of CI is no real phone. */
    @Test
    fun theFiguresOnFortyThousandTracks() {
        val lib = File(instrumentation.targetContext.applicationInfo.nativeLibraryDir).name
        say("Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), libraries: $lib")
        val (copy, opened) = timed { openCopy(folder.path) }
        copy.use {
            say("open: ${ms(opened)}")
            // A whole title, one word many names hold, the first letters of a word.
            for (words in listOf("foret brulee a noel", "etoile", "ri")) {
                measure("search \"$words\"") { assertTrue(search(copy, words).isNotEmpty()) }
            }
            measure("mix of 50") { assertEquals(50, mix(copy, 50u).size) }
        }
    }

    private fun measure(what: String, work: () -> Unit) {
        val times = List(30) { timed(work).second }
        val sorted = times.sorted()
        say("$what: first ${ms(times[0])}, median ${ms(sorted[15])}, slowest ${ms(sorted[29])}")
    }

    private fun <T> timed(work: () -> T): Pair<T, Long> {
        val start = System.nanoTime()
        return work() to System.nanoTime() - start
    }

    private fun ms(nanos: Long) = "%.1f ms".format(nanos / 1e6)

    private fun say(line: String) = Log.i("melodie-trial", line)
}
