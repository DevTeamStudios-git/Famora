package com.famora.mobile.clock

import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.WindowCompat
import kotlin.random.Random

/**
 * The ringing alarm, over the lock screen. Plain Android views: it has to be
 * there at once, also when the rest of the app cannot start yet.
 */
class ClockRingActivity : Activity() {
  private val density get() = resources.displayMetrics.density
  private fun dp(value: Int) = (value * density).toInt()
  private lateinit var pulse: PulseView
  private var shown: Ring? = null
  private var sum: Pair<String, Int>? = null

  // Tempo's colours; see LOOKS in src/lib/tools/settings.ts.
  private val dark get() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
  private val page get() = Color.parseColor(if (dark) "#131314" else "#F8FAFD")
  private val ink get() = if (dark) Color.WHITE else Color.parseColor("#1F1F1F")
  private val muted get() = Color.parseColor(if (dark) "#C4C7C5" else "#5F6368")
  private val line get() = Color.parseColor(if (dark) "#8E918F" else "#747775")
  private val accent get() = Color.parseColor(if (dark) "#A8C7FA" else "#0B57D0")
  private val onAccent get() = Color.parseColor(if (dark) "#131314" else "#FFFFFF")

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    @Suppress("DEPRECATION")
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON else 0)
    if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(0) { } // As onBackPressed.
    show()
  }
  override fun onStart() { super.onStart(); ClockRingService.onRinging = { show() }; show() }
  override fun onStop() { ClockRingService.onRinging = null; super.onStop() }
  override fun onConfigurationChanged(next: Configuration) { super.onConfigurationChanged(next); shown = null; show() }
  /** Back answers nothing: the alarm must be snoozed or stopped. */
  @Deprecated("Deprecated in Java") override fun onBackPressed() = Unit

  private fun show() {
    val ring = ClockRingService.ringing.firstOrNull() ?: run { finishAndRemoveTask(); return }
    WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = !dark; isAppearanceLightNavigationBars = !dark }
    if (shown?.id != ring.id || shown?.at != ring.at) { sum = if (ring.challenge == "none") null else newSum(); shown = ring; setContentView(build(ring)) }
  }

  private fun build(ring: Ring): View {
    val store = ClockStore(this)
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(24), dp(32), dp(24), dp(24))
    }
    fun text(value: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
      text = value; textSize = size; setTextColor(color); gravity = Gravity.CENTER
      if (bold) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    }.also { column.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }

    text(if (ring.kind == "timer") store.word("timeUp", "Time is up") else store.word("alarm", "Alarm"), 16f, accent, bold = true)
    text(if (ring.kind == "timer") ClockNotices.title(this, ring) else ClockAlarms.timeText(this, ring.first), if (ring.kind == "timer") 44f else 72f, ink)
    if (ring.kind == "alarm" && ring.label.isNotEmpty()) text(ring.label, 24f, ink)
    val waiting = ClockRingService.ringing.size - 1
    if (waiting > 0) text(store.word("more", "{count} more waiting").replace("{count}", waiting.toString()), 14f, muted)

    pulse = PulseView(this, accent)
    val small = resources.configuration.screenHeightDp < 640 || sum != null
    column.addView(pulse, LinearLayout.LayoutParams(dp(if (small) 120 else 220), dp(if (small) 120 else 220)).apply { topMargin = dp(16); bottomMargin = dp(16) })
    sum?.let { keypad(column, ring, it, store) }

    if (ring.snooze > 0) column.addView(button(store.word("snooze", "Snooze {minutes} min").replace("{minutes}", ring.snooze.toString()), sum != null) {
      ClockRingService.answer(this, ClockRingService.SNOOZE, ring)
    }, wide())
    if (sum == null) column.addView(button(store.word("stop", "Stop"), true) { ClockRingService.answer(this, ClockRingService.STOP, ring) }, wide())

    return ScrollView(this).apply {
      setBackgroundColor(page)
      isFillViewport = true
      addView(LinearLayout(context).apply { gravity = Gravity.CENTER; addView(column, LinearLayout.LayoutParams(dp(minOf(resources.configuration.screenWidthDp, 480)), WRAP_CONTENT)) })
      // Clear of the camera and the system bars.
      if (Build.VERSION.SDK_INT >= 30) setOnApplyWindowInsetsListener { view, insets ->
        val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
        insets
      } else fitsSystemWindows = true
    }
  }
  private fun wide() = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(12) }

  private fun button(label: String, filled: Boolean, height: Int = 64, press: () -> Unit) = Button(this).apply {
    text = label; textSize = 18f; isAllCaps = false; minHeight = dp(height); stateListAnimator = null
    setTextColor(if (filled) onAccent else ink)
    val shape = GradientDrawable().apply { cornerRadius = dp(32).toFloat(); if (filled) setColor(accent) else { setColor(page); setStroke(dp(1), line) } }
    background = RippleDrawable(ColorStateList.valueOf(if (filled) onAccent and 0x33FFFFFF else accent and 0x33FFFFFF), shape, null)
    setOnClickListener { press() }
  }

  /** As mathsProblem in alarms.ts. */
  private fun newSum(): Pair<String, Int> = when (Random.nextInt(3)) {
    0 -> { val (a, b) = Random.nextInt(11, 50) to Random.nextInt(3, 30); "$a + $b" to a + b }
    1 -> { val (a, b) = Random.nextInt(11, 50) to Random.nextInt(3, 30); "${maxOf(a, b)} − ${minOf(a, b)}" to kotlin.math.abs(a - b) }
    else -> { val (a, b) = Random.nextInt(3, 13) to Random.nextInt(3, 10); "$a × $b" to a * b }
  }

  /** Own keys: a keyboard does not open over the lock screen on every phone. */
  private fun keypad(column: LinearLayout, ring: Ring, sum: Pair<String, Int>, store: ClockStore) {
    var typed = ""
    fun label(size: Float, color: Int) = TextView(this).apply { textSize = size; setTextColor(color); gravity = Gravity.CENTER }
      .also { column.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }
    val hint = label(14f, muted).apply { text = store.word("solve", "Solve this to stop the alarm"); accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
    val task = label(32f, ink)
    fun draw() { task.text = "${sum.first} = ${typed.ifEmpty { "?" }}" }
    draw()
    fun press(key: String) {
      typed = if (key == "⌫") typed.dropLast(1) else typed + key
      if (typed.toInt0() == sum.second) { ClockRingService.answer(this, ClockRingService.STOP, ring); return }
      if (typed.length >= sum.second.toString().length) { typed = ""; hint.text = store.word("wrong", "Not quite. Try again.") }
      draw()
    }
    for (keys in listOf("123", "456", "789", " 0⌫")) column.addView(LinearLayout(this).apply {
      for (key in keys.map { it.toString() }) addView(if (key == " ") View(context) else button(key, false, 52) { press(key) }.apply {
        if (key == "⌫") contentDescription = store.word("erase", "Delete")
      }, LinearLayout.LayoutParams(0, dp(52), 1f).apply { setMargins(dp(4), dp(4), dp(4), dp(4)) })
    }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
  }
  private fun String.toInt0() = toIntOrNull() ?: -1

  /** Rings spreading from a clock face. Stands still when animations are off on the phone. */
  private class PulseView(context: Context, private val color: Int) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var phase = 0.35f
    private val animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 2400; repeatCount = ValueAnimator.INFINITE; interpolator = android.view.animation.LinearInterpolator()
      addUpdateListener { phase = it.animatedValue as Float; invalidate() }
    }
    private val ease = DecelerateInterpolator()
    init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }
    override fun onAttachedToWindow() {
      super.onAttachedToWindow()
      if (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled()) animator.start()
    }
    override fun onDetachedFromWindow() { animator.cancel(); super.onDetachedFromWindow() }
    override fun onDraw(canvas: Canvas) {
      val (x, y) = width / 2f to height / 2f
      val core = width * 0.24f
      for (step in 0..2) {
        val at = (phase + step / 3f) % 1f
        paint.style = Paint.Style.FILL; paint.color = color; paint.alpha = ((1 - at) * 60).toInt()
        canvas.drawCircle(x, y, core + (width / 2f - core) * ease.getInterpolation(at), paint)
      }
      paint.alpha = 255
      canvas.drawCircle(x, y, core, paint)
      paint.color = if (Color.luminance(color) > 0.4) Color.parseColor("#131314") else Color.WHITE
      paint.strokeWidth = core * 0.14f; paint.strokeCap = Paint.Cap.ROUND
      canvas.drawLine(x, y, x, y - core * 0.55f, paint)
      canvas.drawLine(x, y, x + core * 0.4f, y + core * 0.2f, paint)
    }
  }
}
