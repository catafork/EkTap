package np.ektap.conductor.domain

enum class PassengerType(val wire: String) {
    REGULAR("regular"),
    STUDENT("student"),
    SENIOR("senior"),
    ANONYMOUS("anonymous");

    companion object {
        fun fromWire(value: String?): PassengerType =
            entries.firstOrNull { it.wire.equals(value, ignoreCase = true) } ?: REGULAR
    }
}
