package expo.modules.music

import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

class MusicWidgetResumeService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val action = intent?.getStringExtra(EXTRA_ACTION)?.trim().orEmpty()
    if (action.isBlank()) return null
    val widgetData = intent?.getStringExtra(EXTRA_DATA)
    val data = Arguments.createMap().apply {
      putString("action", action)
      putDouble("requestedAtMs", System.currentTimeMillis().toDouble())
      if (!widgetData.isNullOrBlank()) {
        putString("widgetData", widgetData)
      }
    }
    return HeadlessJsTaskConfig(
      TASK_KEY,
      data,
      TASK_TIMEOUT_MS,
      true
    )
  }

  companion object {
    const val TASK_KEY = "MusicWidgetResume"
    const val EXTRA_ACTION = "widgetAction"
    const val EXTRA_DATA = "widgetData"
    const val WAKE_ACTION = "wake"
    private const val TASK_TIMEOUT_MS = 60_000L

    fun launch(context: Context, action: String) {
      try {
        val intent = Intent(context, MusicWidgetResumeService::class.java).apply {
          putExtra(EXTRA_ACTION, action)
        }
        context.startService(intent)
      } catch (_: Exception) {
      }
    }
  }
}
