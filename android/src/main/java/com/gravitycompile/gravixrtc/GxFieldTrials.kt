// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.
package com.gravitycompile.gravixrtc

/**
 * WebRTC field-trial string helpers (0.7.2). Pure functions, no Android calls.
 *
 * A field-trial string is `Name1/Value1/Name2/Value2/`. A name that appears twice is
 * not a valid field-trial string, so every merge here keeps one group per name.
 */
object GxFieldTrials {
    /** The trial group set by `GravixRtc.setup(bweAllocProbe = true)`. */
    const val BWE_PROBING = "WebRTC-Bwe-ProbingConfiguration"
    const val ALLOC_PARAM = "alloc_current_bwe_limit"
    const val ALLOC_VALUE = "10"

    /** Parses [trials] into ordered (name, value) pairs. A missing trailing `/` is tolerated. */
    @JvmStatic
    fun parse(trials: String?): List<Pair<String, String>> {
        if (trials.isNullOrEmpty()) return emptyList()
        val parts = trials.split('/')
        val out = ArrayList<Pair<String, String>>()
        var i = 0
        while (i + 1 < parts.size) {
            val name = parts[i]
            val value = parts[i + 1]
            if (name.isNotEmpty()) out.add(name to value)
            i += 2
        }
        return out
    }

    /** The pairs back as a field-trial string (`""` for none). */
    @JvmStatic
    fun format(pairs: List<Pair<String, String>>): String =
        pairs.joinToString("") { "${it.first}/${it.second}/" }

    /**
     * [base] plus the groups of [extra] whose name [base] does not have yet ([base]
     * wins a name both set, as libwebrtc's first-match lookup did with the 0.7.1
     * concatenation). With no repeated name the result equals `base + extra`.
     */
    @JvmStatic
    fun merge(base: String?, extra: String?): String {
        if (extra.isNullOrEmpty()) return base ?: ""
        if (base.isNullOrEmpty()) return extra
        val have = parse(base)
        val names = have.mapTo(HashSet()) { it.first }
        val added = parse(extra).filter { names.add(it.first) }
        if (added.isEmpty()) return base
        val sep = if (base.endsWith("/")) "" else "/"
        return base + sep + format(added)
    }

    /**
     * Adds the parameter `[param]:[value]` to the group [name] of [trials]: a new
     * group when there is none, appended (`,param:value`) to the app's group when
     * it has one, unchanged when the app's group already sets [param] (the app wins).
     */
    @JvmStatic
    fun withParam(trials: String?, name: String, param: String, value: String): String {
        val pairs = parse(trials)
        val idx = pairs.indexOfFirst { it.first == name }
        if (idx < 0) return merge(trials, "$name/$param:$value/")
        val current = pairs[idx].second
        val keys = current.split(',').map { it.substringBefore(':').trim() }
        if (param in keys) return trials ?: ""
        val updated = if (current.isEmpty()) "$param:$value" else "$current,$param:$value"
        val out = pairs.toMutableList()
        out[idx] = name to updated
        return format(out)
    }

    /** [trials] with `WebRTC-Bwe-ProbingConfiguration/alloc_current_bwe_limit:10/` merged in. */
    @JvmStatic
    fun withBweAllocProbe(trials: String?): String =
        withParam(trials, BWE_PROBING, ALLOC_PARAM, ALLOC_VALUE)

    /** The value of group [name] in [trials], or null. */
    @JvmStatic
    fun find(trials: String?, name: String): String? =
        parse(trials).firstOrNull { it.first == name }?.second
}
