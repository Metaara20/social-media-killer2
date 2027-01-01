import { HOME_CARDS, HOME_TILES, HOME_TILE_SLOTS, moveCard, toggleCardHidden, toggleTile } from "../../lib/homeLayout";
import { useApp } from "../../lib/store";
import type { HomeCardId, ThemePref } from "../../lib/types";
import { Block, Row, Toggle, useSettingsCtx } from "./parts";

const THEMES: { id: ThemePref; label: string }[] = [
  { id: "dark", label: "Dunkel" },
  { id: "light", label: "Hell" },
  { id: "system", label: "Wie das Handy" },
];

/** Colour scheme, home layout, tiles and the calm mode. */
export function AussehenSection() {
  const { settings } = useApp();
  const { change } = useSettingsCtx();

  const move = (id: HomeCardId, dir: -1 | 1) => {
    change({ homeOrder: moveCard(settings.homeOrder, id, dir) });
  };

  return (
    <>
      <Block ids={["theme"]}>
        <Row id="theme">
          <div className="chips">
            {THEMES.map((theme) => (
              <button
                key={theme.id}
                className={`chip ${settings.theme === theme.id ? "active" : ""}`}
                onClick={() => change({ theme: theme.id })}
              >
                {theme.label}
              </button>
            ))}
          </div>
          <p className="tiny">Hell hilft draußen in der Sonne. Standard ist dunkel.</p>
        </Row>
      </Block>

      <Block label="Startseite" ids={["homeCards", "homeTiles", "homeCalm"]}>
        <Row id="homeCards">
          <ul className="home-custom-list">
            {settings.homeOrder.map((id, index) => {
              const card = HOME_CARDS.find((item) => item.id === id);
              if (!card) return null;
              const shown = !settings.homeHidden.includes(id);
              return (
                <li key={id} className="home-custom-row">
                  <label className="home-custom-toggle">
                    <input
                      type="checkbox"
                      checked={shown}
                      onChange={() => change({ homeHidden: toggleCardHidden(settings.homeHidden, id) })}
                    />
                    <span>
                      <b>{card.label}</b>
                      <small>{card.hint}</small>
                    </span>
                  </label>
                  <span className="home-custom-move">
                    <button
                      type="button"
                      className="cal-btn"
                      aria-label={`${card.label} nach oben`}
                      disabled={index === 0}
                      onClick={() => move(id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="cal-btn"
                      aria-label={`${card.label} nach unten`}
                      disabled={index === settings.homeOrder.length - 1}
                      onClick={() => move(id, 1)}
                    >
                      ↓
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="tiny">Der Ring oben und die zwei großen Knöpfe bleiben immer.</p>
        </Row>

        <Row id="homeTiles">
          <div className="home-tile-picks">
            {HOME_TILES.map((tile) => {
              const on = settings.homeTiles.includes(tile.id);
              const full = settings.homeTiles.length >= HOME_TILE_SLOTS && !on;
              return (
                <label key={tile.id} className={`home-tile-pick${full ? " is-full" : ""}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={full}
                    onChange={() => change({ homeTiles: toggleTile(settings.homeTiles, tile.id) })}
                  />
                  <span>{tile.label}</span>
                </label>
              );
            })}
          </div>
          <p className="tiny">
            Höchstens {HOME_TILE_SLOTS} Kacheln. Ist die Reihe voll, schalte erst eine andere aus.
          </p>
        </Row>

        <Row id="homeCalm">
          <Toggle label="" checked={settings.homeCalm} onChange={(homeCalm) => change({ homeCalm })} />
          <p className="tiny">Blendet Serie, Wochenstreifen, Kacheln und Party aus. Es bleiben Ring, Heute und die Knöpfe.</p>
        </Row>
      </Block>

      <Block label="Serie &amp; Tagesziel" ids={["goalEnabled", "jokerEnabled"]}>
        <Row id="goalEnabled">
          <Toggle label="" checked={settings.goalEnabled} onChange={(goalEnabled) => change({ goalEnabled })} />
          <p className="tiny">Die beste Serie wird gespeichert.</p>
        </Row>
        <Row id="jokerEnabled">
          <Toggle label="" checked={settings.jokerEnabled} onChange={(jokerEnabled) => change({ jokerEnabled })} />
          <p className="tiny">
            Der erste Tag über dem Limit in einer Woche (Montag bis Sonntag) bricht die Serie nicht. Er zählt nicht
            als Tag dazu, und ein zweiter verpasster Tag in derselben Woche beendet die Serie. Im Kalender ist er
            markiert.
          </p>
        </Row>
      </Block>
    </>
  );
}
