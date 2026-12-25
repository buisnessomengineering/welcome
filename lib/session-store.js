import session from 'express-session';

export class SQLiteSessionStore extends session.Store {
  constructor(db) {
    super();
    this.db = db;
    this.getStatement = db.prepare('SELECT data, expires FROM sessions WHERE sid = ?');
    this.setStatement = db.prepare(`INSERT INTO sessions (sid, expires, data) VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET expires = excluded.expires, data = excluded.data`);
    this.deleteStatement = db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.touchStatement = db.prepare('UPDATE sessions SET expires = ? WHERE sid = ?');
    this.cleanup = setInterval(() => {
      try { this.db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now()); } catch { /* db may be closing */ }
    }, 60 * 60 * 1000);
    this.cleanup.unref?.();
  }

  get(sid, callback) {
    try {
      const row = this.getStatement.get(sid);
      if (!row || row.expires <= Date.now()) {
        if (row) this.deleteStatement.run(sid);
        callback(null, null);
        return;
      }
      callback(null, JSON.parse(row.data));
    } catch (error) {
      callback(error);
    }
  }

  set(sid, sessionData, callback = () => {}) {
    try {
      const expires = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + 8 * 60 * 60 * 1000;
      this.setStatement.run(sid, Number.isFinite(expires) ? expires : Date.now() + 8 * 60 * 60 * 1000, JSON.stringify(sessionData));
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try { this.deleteStatement.run(sid); callback(null); } catch (error) { callback(error); }
  }

  touch(sid, sessionData, callback = () => {}) {
    try {
      const expires = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + 8 * 60 * 60 * 1000;
      this.touchStatement.run(Number.isFinite(expires) ? expires : Date.now() + 8 * 60 * 60 * 1000, sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }
}
