package com.veszelovszki.car

/** Enough JSON writing for the whole app, with no Android dependency. */
object Json {
    fun obj(vararg fields: Pair<String, Any?>): String =
        fields.joinToString(",", "{", "}") { (key, value) -> "${string(key)}:${value(value)}" }

    fun array(items: Iterable<*>): String = value(items)

    private fun value(value: Any?): String = when (value) {
        null -> "null"
        is Number, is Boolean -> value.toString()
        is Map<*, *> -> value.entries.joinToString(",", "{", "}") { "${string(it.key.toString())}:${value(it.value)}" }
        is Iterable<*> -> value.joinToString(",", "[", "]") { value(it) }
        else -> string(value.toString())
    }

    private fun string(text: String) = buildString {
        append('"')
        for (c in text) when {
            c == '"' || c == '\\' -> append('\\').append(c)
            c < ' ' || c > '~' -> append("\\u%04x".format(c.code))
            else -> append(c)
        }
        append('"')
    }
}
