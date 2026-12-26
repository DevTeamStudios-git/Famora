package com.famora.mobile.clock

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.SystemClock
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Reads a sound file of the member with the phone's own decoders, and gives back plain sound in our own format. */
object ClockImport {
  /** [reason] is one the app knows: UNREADABLE or SILENT. */
  class Refused(val reason: String) : Exception(reason)
  class Result(val bytes: ByteArray, val ms: Int, val cut: Boolean)

  fun read(context: Context, uri: Uri): Result {
    val (samples, cut) = try { decode(context, uri) } catch (_: Exception) { throw Refused("UNREADABLE") }
    if (samples.isEmpty()) throw Refused("UNREADABLE")
    // At least a second, or a short beep turns into a rattle.
    val whole = samples.copyOf(samples.size.coerceIn(ClockTones.RATE, ClockTones.RATE * ClockTones.OWN_SECONDS))
    if (!ClockTones.level(whole)) throw Refused("SILENT")
    return Result(ClockTones.encode(whole), (whole.size * 1000L / ClockTones.RATE).toInt(), cut)
  }

  private fun decode(context: Context, uri: Uri): Pair<FloatArray, Boolean> {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      extractor.setDataSource(context, uri, null)
      val index = (0 until extractor.trackCount).first { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
      extractor.selectTrack(index)
      val format = extractor.getTrackFormat(index)
      codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!).apply { configure(format, null, null, 0); start() }
      var rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
      var float = false
      var mono = FloatArray(rate * 4)
      var count = 0
      var fed = false
      var cut = false
      val info = MediaCodec.BufferInfo()
      // A broken file must not keep us here.
      val deadline = SystemClock.elapsedRealtime() + 30_000
      while (true) {
        if (SystemClock.elapsedRealtime() > deadline) throw IllegalStateException()
        if (!fed) codec.dequeueInputBuffer(5000).takeIf { it >= 0 }?.let { slot ->
          val size = extractor.readSampleData(codec.getInputBuffer(slot)!!, 0)
          fed = size < 0
          if (fed) codec.queueInputBuffer(slot, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
          else { codec.queueInputBuffer(slot, 0, size, extractor.sampleTime, 0); extractor.advance() }
        }
        val slot = codec.dequeueOutputBuffer(info, 5000)
        if (slot == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) codec.outputFormat.let {
          rate = it.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          channels = it.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
          val encoding = if (it.containsKey(MediaFormat.KEY_PCM_ENCODING)) it.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
          float = encoding == AudioFormat.ENCODING_PCM_FLOAT
          if (!float && encoding != AudioFormat.ENCODING_PCM_16BIT) throw IllegalStateException()
        }
        if (slot < 0) continue
        val longest = rate * ClockTones.OWN_SECONDS
        val data: ByteBuffer = codec.getOutputBuffer(slot)!!.order(ByteOrder.nativeOrder())
        data.position(info.offset).limit(info.offset + info.size)
        val frame = channels * if (float) 4 else 2
        while (data.remaining() >= frame) {
          if (count == longest) { cut = true; break }
          if (count == mono.size) mono = mono.copyOf(minOf(mono.size * 2, longest))
          var sum = 0f
          repeat(channels) { sum += if (float) data.float else data.short / 32768f }
          mono[count++] = sum / channels
        }
        codec.releaseOutputBuffer(slot, false)
        if (cut || info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      }
      return ClockTones.resample(mono.copyOf(count), rate) to cut
    } finally {
      try { codec?.stop() } catch (_: Exception) { }
      codec?.release()
      extractor.release()
    }
  }
}
