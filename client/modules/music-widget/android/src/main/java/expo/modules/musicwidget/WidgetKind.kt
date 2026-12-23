package expo.modules.musicwidget

/** The widget types this module provides. One provider class per kind. */
enum class WidgetKind { HERO, COMPACT, LYRICS }

data class WidgetTarget(val id: Int, val kind: WidgetKind)
