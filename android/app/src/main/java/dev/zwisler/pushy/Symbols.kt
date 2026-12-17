package dev.zwisler.pushy

/** Small icons a sender can pick with the `symbol` field; unknown names fall back to the bell. */
object Symbols {
    val all: Map<String, Int> = linkedMapOf(
        "bell" to R.drawable.ic_symbol_bell,
        "check" to R.drawable.ic_symbol_check,
        "warning" to R.drawable.ic_symbol_warning,
        "error" to R.drawable.ic_symbol_error,
        "question" to R.drawable.ic_symbol_question,
        "info" to R.drawable.ic_symbol_info,
        "alarm" to R.drawable.ic_symbol_alarm,
        "calendar" to R.drawable.ic_symbol_calendar,
        "chart" to R.drawable.ic_symbol_chart,
        "robot" to R.drawable.ic_symbol_robot,
        "server" to R.drawable.ic_symbol_server,
        "backup" to R.drawable.ic_symbol_backup,
        "cloud" to R.drawable.ic_symbol_cloud,
        "sync" to R.drawable.ic_symbol_sync,
        "download" to R.drawable.ic_symbol_download,
        "rocket" to R.drawable.ic_symbol_rocket,
        "build" to R.drawable.ic_symbol_build,
        "bolt" to R.drawable.ic_symbol_bolt,
        "shield" to R.drawable.ic_symbol_shield,
        "lock" to R.drawable.ic_symbol_lock,
        "home" to R.drawable.ic_symbol_home,
        "door" to R.drawable.ic_symbol_door,
        "thermostat" to R.drawable.ic_symbol_thermostat,
        "water" to R.drawable.ic_symbol_water,
        "mail" to R.drawable.ic_symbol_mail,
        "person" to R.drawable.ic_symbol_person,
        "heart" to R.drawable.ic_symbol_heart,
        "fitness" to R.drawable.ic_symbol_fitness,
        "package" to R.drawable.ic_symbol_package,
        "cart" to R.drawable.ic_symbol_cart,
        "car" to R.drawable.ic_symbol_car,
        "cake" to R.drawable.ic_symbol_cake,
    )

    fun icon(name: String?): Int = all[name] ?: R.drawable.ic_symbol_bell
}
