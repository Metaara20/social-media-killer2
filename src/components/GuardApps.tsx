import { useEffect, useMemo, useRef, useState } from "react";
import {
  KNOWN_APPS,
  appFamilies,
  appLabel,
  familyKey,
  type AppFamily,
  type GuardApp,
} from "../lib/apps";
import { isNativeApp, listGuardApps } from "../lib/guard";
import { LIMIT_WAIT_SECONDS } from "../lib/safety";
import { updateSettings, useApp } from "../lib/store";
import { useDelayedAction } from "../lib/useDelayed";
import type { AppGroup } from "../lib/types";
import { DraftRange } from "./Range";
import { PendingBanner } from "./Safety";

/**
 * Groups of watched apps, each with its own daily limit. One row per app, not
 * per install variant. A raised limit or a removed app waits thirty seconds
 * (and asks for the PIN when one is set), so a quick tap cannot widen the
 * fence.
 */
export function GuardApps({ onProtected }: { onProtected?: (run: () => void) => void } = {}) {
  const { settings } = useApp();
  const groups = settings.groups;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;

  const [apps, setApps] = useState<GuardApp[]>(KNOWN_APPS);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const { pending, left, schedule, cancel } = useDelayedAction(LIMIT_WAIT_SECONDS);

  useEffect(() => {
    let alive = true;
    void listGuardApps().then((next) => {
      if (!alive) return;
      setApps(next);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  const families = useMemo(() => appFamilies(apps), [apps]);
  const familyByKey = useMemo(() => new Map(families.map((family) => [family.key, family])), [families]);
  const familyOf = (pkg: string): AppFamily =>
    familyByKey.get(familyKey(pkg)) ?? { key: familyKey(pkg), label: appLabel(pkg, apps), packages: [pkg] };

  const groupOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of groups) for (const pkg of group.packages) map.set(pkg, group.id);
    return map;
  }, [groups]);

  const protect = onProtected ?? ((run: () => void) => run());

  const patchGroup = (id: string, patch: Partial<AppGroup>) =>
    updateSettings({
      groups: groupsRef.current.map((group) => (group.id === id ? { ...group, ...patch } : group)),
    });

  const changeLimit = (group: AppGroup, minutes: number) => {
    if (minutes <= group.minutes) {
      patchGroup(group.id, { minutes });
      return;
    }
    protect(() => schedule(`Limit ${minutes} Min für ${group.name}`, () => patchGroup(group.id, { minutes })));
  };

  const removeFamily = (family: AppFamily, groupId: string) => {
    protect(() =>
      schedule(`${family.label} entfernen`, () => {
        updateSettings({
          groups: groupsRef.current.map((group) =>
            group.id === groupId
              ? { ...group, packages: group.packages.filter((pkg) => !family.packages.includes(pkg)) }
              : group,
          ),
        });
      }),
    );
  };

  const toggleFamily = (family: AppFamily, groupId: string) => {
    const current = groupsRef.current;
    const group = current.find((item) => item.id === groupId);
    if (!group) return;
    const inside = family.packages.every((pkg) => group.packages.includes(pkg));
    if (inside) {
      removeFamily(family, groupId);
      return;
    }
    updateSettings({
      groups: current.map((item) => {
        const rest = item.packages.filter((pkg) => !family.packages.includes(pkg));
        return item.id === groupId ? { ...item, packages: [...rest, ...family.packages] } : { ...item, packages: rest };
      }),
    });
  };

  const addGroup = () => {
    const id = `group-${Date.now().toString(36)}`;
    updateSettings({ groups: [...groupsRef.current, { id, name: "Neue Gruppe", minutes: 20, packages: [] }] });
    setEditing(id);
    setQuery("");
  };

  const removeGroup = (group: AppGroup) => {
    protect(() =>
      schedule(`Gruppe ${group.name} entfernen`, () => {
        updateSettings({ groups: groupsRef.current.filter((item) => item.id !== group.id) });
      }),
    );
  };

  const visible = families.filter((family) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      family.label.toLowerCase().includes(needle) ||
      family.packages.some((pkg) => pkg.toLowerCase().includes(needle))
    );
  });

  const tagsOf = (group: AppGroup): AppFamily[] => {
    const unique = new Map<string, AppFamily>();
    for (const pkg of group.packages) {
      const family = familyOf(pkg);
      unique.set(family.key, family);
    }
    return [...unique.values()];
  };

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

      <PendingBanner label={pending?.label ?? ""} left={left} onCancel={cancel} />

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
            <button className="link-btn" onClick={() => removeGroup(group)}>
              Entfernen
            </button>
          </div>

          <DraftRange
            label="Tageslimit dieser Gruppe"
            value={group.minutes}
            min={0}
            max={240}
            step={5}
            suffix="Min"
            onCommit={(minutes) => changeLimit(group, minutes)}
          />

          <div className="tag-row">
            {group.packages.length === 0 ? (
              <span className="tiny">Noch keine Apps in dieser Gruppe.</span>
            ) : (
              tagsOf(group).map((family) => (
                <button
                  key={family.key}
                  className="tag"
                  onClick={() => removeFamily(family, group.id)}
                  aria-label={`${family.label} entfernen`}
                >
                  {family.label} ×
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
                {loading && <p className="app-empty">Lade Apps …</p>}
                {!loading && visible.length === 0 && <p className="app-empty">Keine App passt dazu.</p>}
                {!loading &&
                  visible.map((family) => {
                    const ownerPkg = family.packages.find((pkg) => groupOf.has(pkg));
                    const owner = ownerPkg ? groupOf.get(ownerPkg) : undefined;
                    const checked = family.packages.some((pkg) => groupOf.get(pkg) === group.id);
                    return (
                      <label className="app-row" key={family.key}>
                        <span className="app-name">
                          {family.label}
                          {owner && !checked && (
                            <span className="app-owner">
                              in {groups.find((item) => item.id === owner)?.name ?? "anderer Gruppe"}
                            </span>
                          )}
                        </span>
                        <input type="checkbox" checked={checked} onChange={() => toggleFamily(family, group.id)} />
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
          ? "Das ist die Liste der Apps auf deinem Handy. Verdiente Minuten kommen zu jeder Gruppe dazu. Mehrere Pakete derselben App (TikTok und TikTok Asia) schalten zusammen."
          : "Im Browser wählst du aus einer bekannten Liste. Die installierte Android-App zeigt die Apps, die wirklich auf deinem Handy sind."}
      </p>
    </section>
  );
}
