// Adapted from AlchemiZhou/dhsheet 967ffff (GPL-3.0).
"use client";
import { ReferenceBackground } from "./reference-background";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { SheetData } from "@/lib/sheet-data";
import PROFESSION_PRESETS from "@/data/character/profession-presets.json";
import {
  DOMAIN_COLORS,
  PROFESSION_THEMES,
  type ProfessionThemeId,
} from "@/character/appearance/theme";
import {
  referenceValues,
  referenceCheckValue,
  referenceFieldLabel,
  type ReferenceFieldBox,
} from "@/character/print-reference/model";
import {
  createProfessionStory,
  storyWritingModes,
} from "@/character/profession-setup/story";
import {
  REFERENCE_PAGE_WIDTH,
  REFERENCE_PAGE_HEIGHT,
  REFERENCE_CHARACTER_PORTRAIT,
  splitReferenceFeature,
} from "@/character/print-reference/layout";
import { PrintMarkdown } from "@/character/print-reference/card-body";
import {
  DHOL_SPELLCAST_TRAITS,
  DHOL_SPELLCAST_TRAIT_LABELS,
  legacySpellcastTrait,
  type DholSpellcastTrait,
} from "@/lib/spellcast-trait";

type DualSpellcastBadge = {
  trait: "agility" | "instinct" | "knowledge";
  label: string;
  left: number;
  width: number;
};

const DUAL_SPELLCAST_BADGES: Partial<
  Record<ProfessionThemeId, DualSpellcastBadge[]>
> = {
  witch: [
    { trait: "instinct", label: "本能", left: 387.8, width: 49.5 },
    { trait: "knowledge", label: "知识", left: 518.8, width: 49.5 },
  ],
  assassin: [
    { trait: "agility", label: "敏捷", left: 192.0, width: 49.5 },
    { trait: "knowledge", label: "知识", left: 518.8, width: 49.5 },
  ],
};

export function hiddenDualSpellcastBadges(
  id: ProfessionThemeId,
  sheet: SheetData,
): DualSpellcastBadge[] {
  const badges = DUAL_SPELLCAST_BADGES[id];
  if (!badges) return [];

  const active = new Set<DholSpellcastTrait>(
    DHOL_SPELLCAST_TRAITS.filter((trait) => Boolean(sheet[trait]?.spellcasting)),
  );

  if (active.size === 0) {
    const fallback =
      legacySpellcastTrait(sheet) ??
      DHOL_SPELLCAST_TRAITS.find((trait) => {
        const hint = sheet.cards?.[1]?.cardSelectDisplay?.item3?.trim();
        return hint === trait || hint === DHOL_SPELLCAST_TRAIT_LABELS[trait];
      });
    if (fallback) active.add(fallback);
  }

  return badges.filter((badge) => !active.has(badge.trait));
}

export interface PrintOverflow {
  key: string;
  label: string;
  text: string;
  markdown?: boolean;
}
const width = REFERENCE_PAGE_WIDTH,
  height = REFERENCE_PAGE_HEIGHT;
const box = (rect: number[], fontSize = 10): ReferenceFieldBox => ({
  rect,
  fontSize,
  checkbox: false,
});

function CharacterPortrait({ image }: { image: string }) {
  const portraitUrl = image;
  const { mask, left, top, sizeMM } = REFERENCE_CHARACTER_PORTRAIT;
  return (
    <>
      <svg
        className="reference-story-mask reference-portrait-mask"
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
      >
        <rect
          x={mask[0]}
          y={mask[1]}
          width={mask[2] - mask[0]}
          height={mask[3] - mask[1]}
          fill="white"
        />
      </svg>
      <div className="reference-portrait-title">角色头像</div>
      <div
        className="reference-character-portrait"
        style={{
          left: `${(left / width) * 100}%`,
          top: `${(top / height) * 100}%`,
          width: `${sizeMM}mm`,
          height: `${sizeMM}mm`,
        }}
      >
        <img src={portraitUrl} alt="角色头像" loading="eager" />
      </div>
    </>
  );
}

export function Field({
  box,
  value,
  name,
  question = false,
  fit = true,
  minFontSize = 7.5,
  prose = false,
  markdown = false,
  onOverflow,
}: {
  box: ReferenceFieldBox;
  value: string;
  name: string;
  question?: boolean;
  fit?: boolean;
  minFontSize?: number;
  prose?: boolean;
  markdown?: boolean;
  onOverflow: (entry: PrintOverflow | undefined, key: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!fit) return;
    if (!value) {
      onOverflow(undefined, name);
      return;
    }

    const element = ref.current;
    if (!element) return;
    const content = markdown ? (element.firstElementChild as HTMLElement) : null;
    const notice = content?.nextElementSibling as HTMLElement | undefined;
    if (content && notice) {
      content.hidden = false;
      notice.hidden = true;
    } else element.textContent = value;
    const initial = ((box.fontSize || 10) * 4) / 3;
    let size = initial;
    element.style.fontSize = `${size}px`;
    while (
      size > (minFontSize * 4) / 3 &&
      (element.scrollHeight > element.clientHeight + 1 ||
        element.scrollWidth > element.clientWidth + 1)
    ) {
      size = Math.max((minFontSize * 4) / 3, size - 0.4);
      element.style.fontSize = `${size}px`;
    }
    const overflow =
      element.scrollHeight > element.clientHeight + 1 ||
      element.scrollWidth > element.clientWidth + 1;
    if (content && notice) {
      content.hidden = overflow;
      notice.hidden = !overflow;
    } else if (overflow) element.textContent = "见补充页";
    onOverflow(
      overflow
        ? { key: name, label: referenceFieldLabel(name), text: value, markdown }
        : undefined,
      name,
    );
  }, [box, value, name, onOverflow, fit, minFontSize, markdown]);
  useLayoutEffect(() => () => onOverflow(undefined, name), [name, onOverflow]);
  const [x, y, x2, y2] = box.rect;
  return (
    <div
      ref={ref}
      data-reference-field={name}
      className={`reference-field ${question ? "reference-question" : ""} ${prose ? "reference-prose" : ""} ${/^[12]:(main|off|reserve1|reserve2)\.(name|use|damage)$|^[12]:armor\.(name|threshold|rating)$/.test(name) ? "reference-equipment-value" : ""} ${name === "1:armor.threshold" ? "reference-armor-threshold" : ""}`}
      style={
        {
          left: `${(x / width) * 100}%`,
          top: `${(y / height) * 100}%`,
          width: `${((x2 - x) / width) * 100}%`,
          height: `${((y2 - y) / height) * 100}%`,
          fontSize: ((box.fontSize || 10) * 4) / 3,
          textAlign:
            name === "1:armor.threshold" ||
            /^(total\.|level|exp\.\d+\.bonus)/.test(name.replace(/^[12]:/, ""))
              ? "center"
              : "left",
        } as CSSProperties
      }
    >
      {markdown ? (
        <>
          <PrintMarkdown text={value} />
          <span hidden>见补充页</span>
        </>
      ) : (
        value
      )}
    </div>
  );
}

function FreeStoryPanel({
  column,
  value,
  onOverflow,
}: {
  column: 0 | 1;
  value: string;
  onOverflow: (entry: PrintOverflow | undefined, key: string) => void;
}) {
  const left = column ? 323 : 33;
  const label = column ? "角色介绍" : "背景故事";
  return (
    <>
      <svg
        className="reference-story-mask"
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
      >
        <rect
          x={column ? 316 : 21}
          y="228"
          width="269"
          height="266"
          fill="white"
        />
        <rect
          x={column ? 411 : 111}
          y="216"
          width="70"
          height="10"
          fill="white"
        />
      </svg>
      <div
        className="reference-story-title"
        style={{
          left: `${((column ? 411 : 111) / width) * 100}%`,
          width: `${(70 / width) * 100}%`,
          top: `${(216 / height) * 100}%`,
          height: `${(10 / height) * 100}%`,
        }}
      >
        {label}
      </div>
      <Field
        box={{
          rect: [left, 249, left + 247, 481],
          fontSize: 11,
          checkbox: false,
        }}
        value={value}
        name={column ? "2:story.profile" : "2:story.background"}
        minFontSize={9}
        prose
        onOverflow={onOverflow}
      />
    </>
  );
}

function FeatureFields({
  boxes,
  value,
  name,
  onOverflow,
}: {
  boxes: ReferenceFieldBox[];
  value: string;
  name: string;
  onOverflow: (entry: PrintOverflow | undefined, key: string) => void;
}) {
  const [layout, setLayout] = useState({
    lines: [value, ""],
    fontSize: boxes[0].fontSize,
  });
  useLayoutEffect(() => {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("无法测量装备特性的打印文字");
    let fontSize = boxes[0].fontSize;
    const wrap = () => {
      context.font = `${(fontSize * 4) / 3}px "Reference Ink"`;
      return splitReferenceFeature(
        value,
        boxes.map((box) => ((box.rect[2] - box.rect[0] - 4) * 4) / 3),
        (text) => context.measureText(text).width,
      );
    };
    let result = wrap();
    while (result.remaining && fontSize > 7.5) {
      fontSize = Math.max(7.5, fontSize - 0.3);
      result = wrap();
    }
    setLayout({ lines: result.lines, fontSize });
    onOverflow(
      result.remaining
        ? { key: name, label: referenceFieldLabel(name), text: value }
        : undefined,
      name,
    );
  }, [boxes[0], boxes[1], value, name, onOverflow]);
  return (
    <>
      {boxes.map((box, index) => (
        <Field
          key={index}
          box={{ ...box, fontSize: layout.fontSize }}
          value={layout.lines[index] ?? ""}
          name={index ? `${name}2` : name}
          fit={false}
          onOverflow={onOverflow}
        />
      ))}
    </>
  );
}
export function Tick({ rect, checked }: { rect: number[]; checked: boolean }) {
  if (!checked) return null;
  const [x, y, x2, y2] = rect,
    w = x2 - x,
    h = y2 - y;
  return (
    <path
      stroke="#243d34"
      strokeWidth="1.4"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="reference-tick"
      d={`M${x + w * 0.16} ${y + h * 0.53}l${w * 0.24} ${h * 0.28} ${w * 0.47} ${-h * 0.64}`}
    />
  );
}

function NeutralProfessionFields({
  sheet,
  name,
  page,
  values,
  onOverflow,
}: {
  sheet: SheetData;
  name: string;
  page: 1 | 2;
  values: ReturnType<typeof referenceValues>;
  onOverflow: Parameters<typeof Field>[0]["onOverflow"];
}) {
  const card = sheet.cards?.[0];
  const starting = card?.professionSpecial;
  const startingEvasion = starting?.起始闪避;
  const startingItems = starting?.起始物品 ?? "";
  const rules = card?.description?.trim();
  const hope = starting?.希望特性?.trim();
  const identity = [
    ["子职业", values.subclass],
    ["种族", values.ancestry],
    ["社群", values.community],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => label + "　" + value)
    .join("\n");
  const stats = [
    starting?.起始生命 != null && "起始生命 " + starting.起始生命,
    startingEvasion != null && "起始闪避 " + startingEvasion,
  ]
    .filter(Boolean)
    .join("\n");
  const summary = sheet.characterImage
    ? [identity, stats].filter(Boolean).join("\n")
    : identity;

  return (
    <>
      <Field
        key={page}
        box={page === 1 ? box([9, 3, 164, 51], 23) : box([26, 4, 171, 33], 16)}
        name={`${page}:profession.name`}
        value={name}
        onOverflow={onOverflow}
      />
      {page === 1 ? (
        <>
          {startingEvasion != null && (
            <Field
              box={box([18, 125, 66, 139], 6)}
              name="1:profession.evasion"
              minFontSize={6}
              value={"起始闪避" + startingEvasion}
              onOverflow={onOverflow}
            />
          )}
          {hope && (
            <Field
              box={box([12, 315, 252, 350], 8)}
              name="1:profession.hope"
              prose
              markdown
              minFontSize={7}
              value={hope}
              onOverflow={onOverflow}
            />
          )}
          {rules && (
            <Field
              box={box([12, 622, 252, 804], 9)}
              name="1:profession.rules"
              prose
              markdown
              value={rules}
              onOverflow={onOverflow}
            />
          )}
        </>
      ) : (
        <>
          {sheet.name && (
            <Field
              box={box([216, 8, 580, 45], 12)}
              name="2:name"
              value={sheet.name}
              onOverflow={onOverflow}
            />
          )}
          {([
            [25, 209, "起始数值", sheet.characterImage ? "" : stats],
            [221, 392, "起始物品", startingItems],
            [403, 574, "角色信息", summary],
          ] as const).map(([left, right, label, value]) => {
            if (!value) return null;
            return (
              <Field
                key={label}
                box={box([left, 63, right, 204], 9)}
                name={`2:guide.${label}`}
                value={`${label}\n${value}`}
                prose
                onOverflow={onOverflow}
              />
            );
          })}
        </>
      )}
    </>
  );
}

export function ReferenceSheet({
  sheet,
  id,
  page,
  customRules = false,
  customHope = false,
  onOverflow,
}: {
  sheet: SheetData;
  id?: ProfessionThemeId;
  page: 1 | 2;
  customRules?: boolean;
  customHope?: boolean;
  onOverflow: (entry: PrintOverflow | undefined, key: string) => void;
}) {
  // The neutral backgrounds reuse the warrior form's field coordinates.
  const preset = PROFESSION_PRESETS[id ?? "warrior"];
  const fields = preset.pages[page - 1].fields as unknown as Record<
    string,
    ReferenceFieldBox
  >;
  const values = referenceValues(sheet);
  const profession = id
    ? preset.name
    : sheet.cards?.[0]?.name || sheet.professionRef?.name || sheet.profession || "职业";

  const story =
    sheet.professionStory ?? createProfessionStory(id ? sheet.cards?.[0] : undefined);
  const modes = storyWritingModes(sheet);
  const spellcast = !id && legacySpellcastTrait(sheet);
  return (
    <section
      className={`a4-page reference-sheet${id ? "" : " reference-neutral"}`}
      aria-label={`${profession}${id ? "原版模板" : "角色卡"}第${page}页`}
      style={
        {
          "--reference-ink": id ? preset.ink : "#292929",
          "--reference-primary": id
            ? DOMAIN_COLORS[PROFESSION_THEMES[id].domains[0]]
            : "#555",
        } as CSSProperties
      }
    >
      <div className="reference-canvas">
        <ReferenceBackground
          asset={`${id ?? "neutral"}-${page}`}
          alt={`${profession}第${page}页${id ? "原版" : ""}版式`}
        />
        {!id && (
          <NeutralProfessionFields
            sheet={sheet}
            name={profession}
            page={page}
            values={values}
            onOverflow={onOverflow}
          />
        )}
        {id && page === 1 && (customRules || customHope) && (
          <>
            <svg
              className="reference-story-mask"
              viewBox={`0 0 ${width} ${height}`}
              aria-hidden="true"
            >
              {customRules && (
                <rect x="5" y="620" width="252" height="186" fill="white" />
              )}
              {customHope && (
                <rect x="5" y="316" width="252" height="34" fill="white" />
              )}
            </svg>
            {customRules && (
              <Field
                box={box([12, 623, 252, 802], 9)}
                name="1:profession.rules"
                prose
                minFontSize={7.5}
                value={(sheet.cards[0].description || "").replace(
                  /(\*{1,3})([^*\n]+)\1/g,
                  "$2",
                )}
                onOverflow={onOverflow}
              />
            )}
            {customHope && (
              <Field
                box={box([12, 317, 252, 349], 8)}
                name="1:profession.hope"
                prose
                minFontSize={7}
                value={(
                  sheet.cards[0].professionSpecial?.希望特性 || ""
                ).replace(/(\*{1,3})([^*\n]+)\1/g, "$2")}
                onOverflow={onOverflow}
              />
            )}
          </>
        )}
        {page === 2 && sheet.characterImage && (
          <CharacterPortrait image={sheet.characterImage} />
        )}
        {Object.entries(fields)
          .filter(
            ([name, definition]) =>
              !definition.checkbox &&
              values[name] &&
              !(
                page === 2 &&
                ((name.startsWith("background.") &&
                  modes.background === "free") ||
                  (name.startsWith("relationship.") &&
                    modes.connections === "profile"))
              ) &&
              !name.endsWith("feature2"),
          )
          .map(([name, definition]) => {
            let adjusted = definition;
            if (name.endsWith(".feature")) {
              const second = fields[name + "2"];
              if (second)
                return (
                  <FeatureFields
                    key={name}
                    boxes={[definition, second]}
                    value={values[name]}
                    name={`${page}:${name}`}
                    onOverflow={onOverflow}
                  />
                );
            }
            if (page === 2 && /^(background|relationship)\./.test(name))
              adjusted = {
                ...definition,
                rect: [
                  definition.rect[0],
                  definition.rect[1] + 13,
                  definition.rect[2],
                  definition.rect[3] - 3,
                ],
                fontSize: 10,
              };
            return (
              <Field
                key={name}
                box={adjusted}
                value={values[name]}
                name={`${page}:${name}`}
                onOverflow={onOverflow}
              />
            );
          })}
        {page === 2 &&
          (["background", "connections"] as const).flatMap((group, column) =>
            modes[group] !== "questions"
              ? []
              : story[group].map((entry, i) => entry.question && (
                  <Field
                    key={`${group}${i}`}
                    box={box(
                      [
                        column ? 323 : 32.8,
                        254 + i * 77,
                        (column ? 323 : 32.8) + 247,
                        276 + i * 77,
                      ],
                      7.5,
                    )}
                    value={entry.question}
                    question
                    name={`question:${group}:${i}`}
                    onOverflow={onOverflow}
                  />
                )),
          )}
        {page === 2 && modes.background === "free" && (
          <FreeStoryPanel
            column={0}
            value={sheet.characterBackground ?? ""}
            onOverflow={onOverflow}
          />
        )}
        {page === 2 && modes.connections === "profile" && (
          <FreeStoryPanel
            column={1}
            value={sheet.characterAppearance ?? ""}
            onOverflow={onOverflow}
          />
        )}
        <svg
          className="reference-marks"
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
        >
          {Object.entries(fields)
            .filter(
              ([name, definition]) =>
                definition.checkbox &&
                /^(mark\.|track\.armor\.|guide\.)/.test(name),
            )
            .map(([name, definition]) => (
              <Tick
                key={name}
                rect={definition.rect}
                checked={referenceCheckValue(name, sheet)}
              />
            ))}
          {page === 1 && (
            <>
              {id && hiddenDualSpellcastBadges(id, sheet).map((badge) => (
                <g
                  key={`spellcast-mask-${badge.trait}`}
                  data-spellcast-mask={badge.trait}
                >
                  <rect
                    x={badge.left - 0.5}
                    y={59.0}
                    width={badge.width + 1}
                    height={8.2}
                    fill="white"
                  />
                  <rect
                    x={badge.left}
                    y={66.7}
                    width={badge.width}
                    height={8.9}
                    rx={1.5}
                    fill="#3d3b3c"
                  />
                  <text
                    x={badge.left + badge.width / 2}
                    y={71.45}
                    fill="white"
                    fontSize="7.2"
                    fontWeight="700"
                    textAnchor="middle"
                    dominantBaseline="central"
                    letterSpacing="2.2"
                    fontFamily='"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif'
                  >
                    {badge.label}
                  </text>
                </g>
              ))}
              {!id &&
                DHOL_SPELLCAST_TRAITS.filter(
                  (trait) => sheet[trait]?.spellcasting || spellcast === trait,
                ).map((trait) => {
                  const x = fields[`total.${trait}`].rect[0] + 15;
                  return (
                    <text
                      key={trait}
                      x={x}
                      y={64}
                      fill="#555"
                      fontFamily="sans-serif"
                      fontSize="7.2"
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      施法属性
                    </text>
                  );
                })}
              {(["hp", "stress"] as const).map((kind) => {
                const max =
                  Number(sheet[kind === "hp" ? "hpMax" : "stressMax"]) || 0;
                const count = Math.min(18, Math.max(12, max));
                const [left, top, , bottom] = fields[`slot.${kind}.1`].rect;
                const right = fields[`slot.${kind}.12`].rect[2];
                const gap = 1.36;
                const pitch = (right - left + gap) / count;
                return (
                  <g key={kind} data-track={kind}>
                    {count > 12 && (
                      <rect
                        x={left - 1}
                        y={top - 1}
                        width={right - left + 2}
                        height={bottom - top + 2}
                        fill="white"
                      />
                    )}
                    {Array.from({ length: count }, (_, i) => {
                      const x = left + i * pitch;
                      const r =
                        count === 12
                          ? fields[`slot.${kind}.${i + 1}`].rect
                          : [x, top, x + pitch - gap, bottom];
                      return (
                        <g key={`${kind}${i}`}>
                          <rect
                            x={r[0]}
                            y={r[1]}
                            width={r[2] - r[0]}
                            height={r[3] - r[1]}
                            rx="1.5"
                            fill="white"
                            stroke={i < max ? "#555" : "#c4c4c4"}
                            strokeWidth=".8"
                            strokeDasharray={i < max ? undefined : "2 2"}
                          />
                          <Tick rect={r} checked={Boolean(sheet[kind]?.[i])} />
                        </g>
                      );
                    })}
                  </g>
                );
              })}
              <rect x="426.4" y="166.6" width="67" height="11" fill="white" />
              {Array.from({ length: 6 }, (_, i) => {
                const r = fields[`proficiency.${i + 1}`].rect;
                const filled = Array.isArray(sheet.proficiency)
                  ? sheet.proficiency[i]
                  : i < sheet.proficiency;
                return (
                  <circle
                    key={i}
                    cx={(r[0] + r[2]) / 2}
                    cy={(r[1] + r[3]) / 2}
                    r={(r[2] - r[0]) / 2}
                    stroke="#555"
                    strokeWidth=".8"
                    fill={filled ? "#444" : "white"}
                  />
                );
              })}
              {(sheet.hopeMax ?? 6) > 6 && (
                <path
                  d="M33.36 292.88H230.67L237.01 299.22V302.92L230.67 309.26H33.36L27.01 302.92V299.22Z"
                  fill={id ? "#e3dcd3" : "#dedede"}
                />
              )}
              {Array.from(
                { length: Math.max(6, Math.min(12, sheet.hopeMax ?? 6)) },
                (_, i) => {
                  const n = Math.max(6, Math.min(12, sheet.hopeMax ?? 6)),
                    cx = 45.8 + (i * 172.5) / (n - 1);
                  return (
                    <g key={`hope${i}`}>
                      {n > 6 && (
                        <path d={`M${cx - 8} 301l8-8 8 8-8 8z`} fill="white" />
                      )}
                      <Tick
                        rect={[cx - 5, 296.2, cx + 5, 306]}
                        checked={i < sheet.hope}
                      />
                    </g>
                  );
                },
              )}
              <rect x="14" y="566" width="215" height="14" fill="white" />
              {Array.from({ length: 20 }, (_, i) => {
                const x = i < 10 ? 15.2 + i * 10.8 : 130.3 + (i - 10) * 9.6;
                return (
                  <g key={`gold${i}`}>
                    {i < 10 ? (
                      <circle
                        cx={x + 3.8}
                        cy="574.7"
                        r="3.8"
                        fill="white"
                        stroke="#bbb"
                        strokeWidth=".65"
                      />
                    ) : (
                      <path
                        d={`M${x + 2} 568h4l-1 3q5 6 1 8h-5q-4-2 1-8z`}
                        fill="white"
                        stroke="#bbb"
                        strokeWidth=".65"
                      />
                    )}
                    <Tick
                      rect={[x, 570.5, x + 7.6, 578.5]}
                      checked={Boolean(sheet.gold[i])}
                    />
                  </g>
                );
              })}
              <Tick
                rect={fields["gold.chest"].rect}
                checked={Boolean(sheet.gold[20])}
              />
            </>
          )}
        </svg>
      </div>
    </section>
  );
}
