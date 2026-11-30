import { useEffect, useMemo, useState } from "react";
import { KNOWN_APPS, appLabel, type GuardApp } from "../lib/apps";
import { isNativeApp, listGuardApps } from "../lib/guard";
import { updateSettings, useApp } from "../lib/store";
import type { AppGroup } from "../lib/types";
import { Range } from "./Range";

/**
 * Groups of watched apps, each with its own daily limit. An app belongs to
 * exactly one group, so the limits never fight each other.
 */
export function GuardApps() {
  const { settings } = useApp();
  const groups = settings.groups;
  const [apps, setApps] = useState<GuardApp[]>(KNOWN_APPS);
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    void listGuardApps().then((next) => {
      if (alive) setApps(next);
    });
    return () => {
      alive = false;
    };
  }, []);

  const groupOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of groups) for (const pkg of group.packages) map.set(pkg, group.id);
    return map;
  }, [groups]);

  const saveGroups = (next: AppGroup[]) => updateSettings({ groups: next });

  const patchGroup = (id: string, patch: Partial<AppGroup>) =>
    saveGroups(groups.map((group) => (group.id === id ? { ...group, ...patch } : group)));

  const toggle = (pkg: string, groupId: string) => {
    const current = groups.find((group) => group.id === groupId);
    if (!current) return;
    const had = current.packages.includes(pkg);
    saveGroups(
      groups.map((group) => {
        const rest = group.packages.filter((item) => item !== pkg);
        if (group.id !== groupId) return { ...group, packages: rest };
        return { ...group, packages: had ? rest : [...rest, pkg] };
      }),
    );
  };

  const addGroup = () => {
    const id = `group-${Date.now().toString(36)}`;
    saveGroups([...groups, { id, name: "Neue Gruppe", minutes: 20, packages: [] }]);
    setEditing(id);
    setQuery("");
  };

  const removeGroup = (id: string) => {
    saveGroups(groups.filter((group) => group.id !== id));
    if (editing === id) setEditing(null);
  };

  const visible = apps.filter((app) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return app.label.toLowerCase().includes(needle) || app.pkg.toLowerCase().includes(needle);
  });

  return (
    <section className="card">
      <div className="row-between">
        <span className="label">Apps &amp; Limits</span>
        <span className="label dim">
          {groups.length} {groups.length === 1 ? "Gruppe" : "Gruppen"}
        </span>
      </div>
      <p className="note">
        Steck die Apps, in denen du Zeit verlierst, in Gruppen — jede Gruppe hat ihr eigenes Tageslimit. Der Wächter
        deckt nur diese Apps ab.
      </p>

      {groups.length === 0 && (
        <p className="note">
          Noch keine Gruppe. Leg eine an und wähle die Apps aus — bis dahin hat der Wächter nichts zu sperren.
        </p>
      )}

      {groups.map((group) => (
        <div className="group" key={group.id}>
          <div className="row-between">
            <input
              className="group-name"
              value={group.name}
              maxLength={24}
              aria-label="Name der Gruppe"
              onChange={(event) => patchGroup(group.id, { name: event.target.value })}
            />
            <button className="link-btn" onClick={() => removeGroup(group.id)}>
              Entfernen
            </button>
          </div>

          <Range
            label="Tageslimit dieser Gruppe"
            value={group.minutes}
            min={0}
            max={240}
            step={5}
            suffix={group.minutes === 0 ? "locked" : "min"}
            onChange={(minutes) => patchGroup(group.id, { minutes })}
          />

          <div className="tag-row">
            {group.packages.length === 0 ? (
              <span className="tiny">Noch keine Apps in dieser Gruppe.</span>
            ) : (
              group.packages.map((pkg) => (
                <button
                  key={pkg}
                  className="tag"
                  onClick={() => toggle(pkg, group.id)}
                  aria-label={`${appLabel(pkg, apps)} entfernen`}
                >
                  {appLabel(pkg, apps)} ×
                </button>
              ))
            )}
          </div>

          <button className="btn ghost" onClick={() => setEditing(editing === group.id ? null : group.id)}>
            {editing === group.id ? "Fertig" : "Apps wählen"}
          </button>

          {editing === group.id && (
            <div className="app-picker">
              <input
                className="app-search"
                value={query}
                placeholder="Apps suchen"
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="app-list">
                {visible.length === 0 && <p className="app-empty">Keine App passt dazu.</p>}
                {visible.map((app) => {
                  const owner = groupOf.get(app.pkg);
                  const checked = owner === group.id;
                  return (
                    <label className="app-row" key={app.pkg}>
                      <span className="app-name">
                        {app.label}
                        {owner && !checked && (
                          <span className="app-owner">
                            in {groups.find((item) => item.id === owner)?.name ?? "anderer Gruppe"}
                          </span>
                        )}
                      </span>
                      <input type="checkbox" checked={checked} onChange={() => toggle(app.pkg, group.id)} />
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ))}

      <button className="btn" onClick={addGroup}>
        Gruppe hinzufügen
      </button>

      <p className="tiny">
        {isNativeApp()
          ? "Das ist die Liste der Apps auf deinem Handy. Verdiente Minuten kommen zu jeder Gruppe dazu."
          : "Im Browser wählst du aus einer bekannten Liste. Die installierte Android-App zeigt die Apps, die wirklich auf deinem Handy sind."}
      </p>
    </section>
  );
}
