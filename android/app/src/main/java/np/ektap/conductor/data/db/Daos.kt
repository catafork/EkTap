package np.ektap.conductor.data.db

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface CardDao {
    @Query("SELECT * FROM cards WHERE uid = :uid")
    suspend fun get(uid: String): CardEntity?

    @Query("SELECT * FROM cards WHERE uid IN (:uids)")
    suspend fun getAll(uids: List<String>): List<CardEntity>

    @Upsert
    suspend fun upsert(cards: List<CardEntity>)

    @Query("DELETE FROM cards WHERE uid IN (:uids)")
    suspend fun delete(uids: List<String>)

    @Query("DELETE FROM cards")
    suspend fun clear()
}

@Dao
interface StopDao {
    @Query("SELECT * FROM stops ORDER BY seq")
    fun observeAll(): Flow<List<StopEntity>>

    @Upsert
    suspend fun upsert(stops: List<StopEntity>)

    @Query("DELETE FROM stops")
    suspend fun clear()
}

@Dao
interface OpenRideDao {
    @Query("SELECT * FROM open_rides WHERE cardUid = :uid")
    suspend fun get(uid: String): OpenRideEntity?

    @Query("SELECT * FROM open_rides")
    suspend fun all(): List<OpenRideEntity>

    @Query("SELECT COUNT(*) FROM open_rides")
    fun observeCount(): Flow<Int>

    @Upsert
    suspend fun upsert(ride: OpenRideEntity)

    @Query("DELETE FROM open_rides WHERE cardUid = :uid")
    suspend fun delete(uid: String)

    @Query("DELETE FROM open_rides")
    suspend fun clear()
}

@Dao
interface OutboxDao {
    @Upsert
    suspend fun insert(events: List<OutboxEventEntity>)

    @Query("SELECT * FROM outbox_events WHERE synced = 0 ORDER BY ts LIMIT :limit")
    suspend fun unsynced(limit: Int): List<OutboxEventEntity>

    @Query("SELECT COUNT(*) FROM outbox_events WHERE synced = 0")
    fun observePendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM outbox_events WHERE synced = 0")
    suspend fun pendingCount(): Int

    @Query("SELECT COUNT(*) FROM outbox_events WHERE synced = 0 AND type = 'ON' AND cardUid = :uid AND ts >= :sinceMs")
    suspend fun unsyncedRidesSince(uid: String, sinceMs: Long): Int

    @Query("UPDATE outbox_events SET synced = 1 WHERE clientId = :clientId")
    suspend fun markSynced(clientId: String)

    @Query("UPDATE outbox_events SET farePaisa = :farePaisa WHERE clientId = :clientId")
    suspend fun setFare(clientId: String, farePaisa: Long)

    @Query("SELECT * FROM outbox_events WHERE farePaisa IS NOT NULL AND ts >= :sinceMs ORDER BY ts")
    fun observeFaresSince(sinceMs: Long): Flow<List<OutboxEventEntity>>

    @Query("DELETE FROM outbox_events")
    suspend fun clear()
}

@Dao
interface MetaDao {
    @Query("SELECT value FROM meta WHERE `key` = :key")
    suspend fun get(key: String): String?

    @Query("SELECT value FROM meta WHERE `key` = :key")
    fun observe(key: String): Flow<String?>

    @Upsert
    suspend fun put(entry: MetaEntity)

    @Query("DELETE FROM meta")
    suspend fun clear()
}
