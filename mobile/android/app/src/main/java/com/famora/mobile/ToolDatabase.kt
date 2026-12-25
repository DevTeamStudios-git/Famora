package com.famora.mobile

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

/**
 * The personal tools of a member on this phone, in the shape of LocalRecord in
 * src/lib/tools/records.ts. The rules for joining changes are in that file and
 * run in the app; here a record is only replaced where nothing can get lost.
 */
class ToolDatabase private constructor(context: Context) : SQLiteOpenHelper(context, "famora-tools.db", null, 1) {
  companion object {
    @Volatile private var open: ToolDatabase? = null
    fun of(context: Context) = open ?: synchronized(this) { open ?: ToolDatabase(context.applicationContext).also { open = it } }
    private val COLUMNS = arrayOf("id", "tool", "kind", "data", "rev", "base", "dirty", "editedAt")
  }

  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL("CREATE TABLE records (user TEXT NOT NULL, id TEXT NOT NULL, tool TEXT NOT NULL, kind TEXT NOT NULL, " +
      "data TEXT, rev INTEGER NOT NULL, base TEXT, dirty INTEGER NOT NULL, editedAt INTEGER NOT NULL, PRIMARY KEY (user, id))")
    db.execSQL("CREATE INDEX records_place ON records (user, tool, kind)")
    db.execSQL("CREATE INDEX records_dirty ON records (user, dirty)")
    db.execSQL("CREATE TABLE cursors (user TEXT PRIMARY KEY, rev INTEGER NOT NULL)")
  }
  override fun onUpgrade(db: SQLiteDatabase, from: Int, to: Int) = Unit

  private fun Cursor.json(column: Int): Any = if (isNull(column)) JSONObject.NULL else JSONObject(getString(column))
  private fun query(where: String, vararg values: String, limit: Int? = null): List<JSONObject> =
    readableDatabase.query("records", COLUMNS, where, values, null, null, "editedAt, id", limit?.toString()).use { rows ->
      buildList {
        while (rows.moveToNext()) add(JSONObject().put("id", rows.getString(0)).put("tool", rows.getString(1)).put("kind", rows.getString(2))
          .put("data", rows.json(3)).put("rev", rows.getLong(4)).put("base", rows.json(5)).put("dirty", rows.getInt(6)).put("editedAt", rows.getLong(7)))
      }
    }

  /** What a tool shows: nothing that is deleted. */
  fun list(user: String, tool: String, kind: String) = query("user = ? AND tool = ? AND kind = ? AND data IS NOT NULL", user, tool, kind)
  fun find(user: String, id: String) = query("user = ? AND id = ?", user, id).firstOrNull()
  fun waiting(user: String, limit: Int) = query("user = ? AND dirty = 1", user, limit = limit)
  fun count(user: String) = readableDatabase.compileStatement("SELECT COUNT(*) FROM records WHERE user = ? AND dirty = 1")
    .use { it.bindString(1, user); it.simpleQueryForLong() }
  fun cursor(user: String): Long = readableDatabase.rawQuery("SELECT rev FROM cursors WHERE user = ?", arrayOf(user))
    .use { if (it.moveToFirst()) it.getLong(0) else 0 }

  private fun put(db: SQLiteDatabase, user: String, row: JSONObject) {
    val dirty = row.getInt("dirty")
    // A deletion the server knows about leaves nothing behind.
    if (row.isNull("data") && dirty == 0) { db.delete("records", "user = ? AND id = ?", arrayOf(user, row.getString("id"))); return }
    db.insertWithOnConflict("records", null, ContentValues().apply {
      put("user", user); put("id", row.getString("id")); put("tool", row.getString("tool")); put("kind", row.getString("kind"))
      put("data", if (row.isNull("data")) null else row.getJSONObject("data").toString()); put("rev", row.getLong("rev"))
      put("base", if (row.isNull("base")) null else row.getJSONObject("base").toString()); put("dirty", dirty)
      put("editedAt", row.getLong("editedAt"))
    }, SQLiteDatabase.CONFLICT_REPLACE)
  }
  private fun <T> change(work: (SQLiteDatabase) -> T): T {
    val db = writableDatabase
    db.beginTransaction()
    try { return work(db).also { db.setTransactionSuccessful() } } finally { db.endTransaction() }
  }

  /**
   * Saves [rows], each with the `editedAt` and `rev` it was worked out from in
   * `was`. False, and nothing saved, when one has changed meanwhile.
   */
  fun write(user: String, rows: JSONArray, cursor: Long?): Boolean = change { db ->
    for (i in 0 until rows.length()) {
      val row = rows.getJSONObject(i)
      val was = row.optJSONObject("was")
      val now = find(user, row.getString("id"))
      if (now?.getLong("editedAt") != was?.getLong("editedAt") || now?.getLong("rev") != was?.getLong("rev")) return@change false
    }
    for (i in 0 until rows.length()) put(db, user, rows.getJSONObject(i))
    if (cursor != null) db.insertWithOnConflict("cursors", null,
      ContentValues().apply { put("user", user); put("rev", cursor) }, SQLiteDatabase.CONFLICT_REPLACE)
    true
  }

  /** A change made without the app, for instance on the lock screen; the app sends it. The same as editRecord. */
  fun edit(user: String, id: String, change: (JSONObject) -> JSONObject?): Boolean = change { db ->
    val row = find(user, id) ?: return@change false
    val before = row.optJSONObject("data") ?: return@change false
    val next = change(JSONObject(before.toString())) ?: return@change false
    if (row.getInt("dirty") == 0) row.put("base", before)
    row.put("data", next).put("dirty", 1).put("editedAt", maxOf(System.currentTimeMillis(), row.getLong("editedAt") + 1))
    put(db, user, row)
    true
  }

  /**
   * Records of the server that came with a push message. One with unsent
   * changes is left alone: the app joins the two when it next syncs, as the
   * cursor stays where it was.
   */
  fun receive(user: String, records: JSONArray): Boolean = change { db ->
    var changed = false
    for (i in 0 until records.length()) {
      val row = records.getJSONObject(i)
      val now = find(user, row.getString("id"))
      if (now != null && (now.getInt("dirty") == 1 || now.getLong("rev") >= row.getLong("rev"))) continue
      put(db, user, JSONObject(row.toString()).put("base", JSONObject.NULL).put("dirty", 0))
      changed = true
    }
    changed
  }

  /** Signed out. What was never sent stays for the next time this member signs in here. */
  fun forget(user: String) = change { db ->
    if (count(user) == 0L) {
      db.delete("records", "user = ?", arrayOf(user))
      db.delete("cursors", "user = ?", arrayOf(user))
    }
  }
}
