package np.ektap.conductor.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [CardEntity::class, StopEntity::class, OpenRideEntity::class, OutboxEventEntity::class, MetaEntity::class],
    version = 1,
    exportSchema = true,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun cards(): CardDao
    abstract fun stops(): StopDao
    abstract fun openRides(): OpenRideDao
    abstract fun outbox(): OutboxDao
    abstract fun meta(): MetaDao

    companion object {
        fun create(context: Context): AppDatabase =
            Room.databaseBuilder(context, AppDatabase::class.java, "ektap.db").build()
    }
}
