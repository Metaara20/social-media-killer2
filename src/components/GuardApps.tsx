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
    saveGroups([...groups, { id, name: "New group", minutes: 20, packages: [] }]);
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
        <span className="label">Apps &amp; limits</span>
        <span className="label dim">
          {groups.length} {groups.length === 1 ? "group" : "groups"}
        </span>
      </div>
      <p className="note">
        Put the apps you lose time to into groups and give each group its own daily limit. The guard only ever covers
        the apps you picked here.
      </p>

      {groups.length === 0 && (
        <p className="note">
          No group yet. Add one and pick the apps it should watch — until then the guard has nothing to block.
        </p>
      )}

      {groups.map((group) => (
        <div className="group" key={group.id}>
          <div className="row-between">
            <input
              className="group-name"
              value={group.name}
              maxLength={24}
              aria-label="Group name"
              onChange={(event) => patchGroup(group.id, { name: event.target.value })}
            />
            <button className="link-btn" onClick={() => removeGroup(group.id)}>
              Remove
            </button>
          </div>

          <Range
            label="Daily limit for this group"
            value={group.minutes}
            min={0}
            max={240}
            step={5}
            suffix={group.minutes === 0 ? "locked" : "min"}
            onChange={(minutes) => patchGroup(group.id, { minutes })}
          />

          <div className="tag-row">
            {group.packages.length === 0 ? (
              <span className="tiny">No apps in this group yet.</span>
            ) : (
              group.packages.map((pkg) => (
                <button
                  key={pkg}
                  className="tag"
                  onClick={() => toggle(pkg, group.id)}
                  aria-label={`Remove ${appLabel(pkg, apps)}`}
                >
                  {appLabel(pkg, apps)} ×
                </button>
              ))
            )}
          </div>

          <button className="btn ghost" onClick={() => setEditing(editing === group.id ? null : group.id)}>
            {editing === group.id ? "Done" : "Pick apps"}
          </button>

          {editing === group.id && (
            <div className="app-picker">
              <input
                className="app-search"
                value={query}
                placeholder="Search apps"
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="app-list">
                {visible.length === 0 && <p className="app-empty">No app matches that.</p>}
                {visible.map((app) => {
                  const owner = groupOf.get(app.pkg);
                  const checked = owner === group.id;
                  return (
                    <label className="app-row" key={app.pkg}>
                      <span className="app-name">
                        {app.label}
                        {owner && !checked && (
                          <span className="app-owner">
                            in {groups.find((item) => item.id === owner)?.name ?? "another group"}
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
        Add a group
      </button>

      <p className="tiny">
        {isNativeApp()
          ? "This list is what is installed on your phone. Minutes earned by training are added to every group."
          : "In the browser you pick from a known list. The installed Android app lists the apps that are really on your phone."}
      </p>
    </section>
  );
}
