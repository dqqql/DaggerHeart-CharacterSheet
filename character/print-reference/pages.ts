import type { SheetData } from "@/lib/sheet-data";
import {
  getDisplayedHpMax,
  getDisplayedStressMax,
} from "@/lib/domain-card-derived-stats";
import { referenceValues, referenceCheckValue } from "./model";
import { upgradeOptionsData as upgrades } from "@/data/list/upgrade";
import {
  createProfessionStory,
  storyWritingModes,
} from "../profession-setup/story";
import { resolveProfessionThemeId } from "../appearance/theme";

export const groups = {
  front: "正面",
  back: "背面与升级",
  focus: "聚焦卡",
  inventory: "库存卡",
  rangerCompanion: "游侠伙伴",
  armorTemplate: "主板扩展",
  adventureNotes: "冒险笔记",
  beastForms: "野兽形态",
  martialStances: "武术架势",
};
export type Group = keyof typeof groups;
export type Format = "preview" | "pdf" | "html";
export type Block = [string, string];
export const keys = Object.keys(groups) as Group[];
export function deck(s: SheetData, key: "focus" | "inventory") {
  return (
    key === "focus" ? s.cards.slice(1) : (s.inventory_cards ?? [])
  ).filter((c) => c?.name?.trim());
}
export function defaults(s: SheetData) {
  return keys.filter((k) => {
    if (k === "front" || k === "back") return true;
    if (k === "focus" || k === "inventory") return deck(s, k).length > 0;
    return (
      s.pageVisibility?.[k] ??
      (k === "rangerCompanion" && s.includePageThreeInExport)
    );
  });
}

// Combat totals have already been committed by sheet finalization. Only these
// two maxima are stored as bases. Never write displayed maxima into recovery data.
export function printValues(s: SheetData): SheetData {
  return {
    ...s,
    hpMax: getDisplayedHpMax(s),
    stressMax: getDisplayedStressMax(s),
  };
}
const marks = (values?: boolean[]) =>
  (values ?? []).map((on) => (on ? "■" : "□")).join("");
const line = (...parts: unknown[]) =>
  parts.filter((x) => x != null && x !== "").join("  ·  ");

export function genericFront(s: SheetData): Block[] {
  const v = referenceValues(s),
    card = s.cards[0];
  const rows: Block[] = [
    [
      "角色",
      line(
        s.name,
        s.professionRef?.name || card?.name || s.profession,
        v.subclass,
        v.ancestry,
        v.community,
        "等级 " + s.level,
      ),
    ],
    [
      "属性",
      ["agility", "strength", "finesse", "instinct", "presence", "knowledge"]
        .map(
          (k, i) =>
            ["敏捷", "力量", "灵巧", "本能", "风度", "知识"][i] +
            " " +
            v["total." + k] +
            (referenceCheckValue("mark." + k, s) ? " ✓" : ""),
        )
        .join("   "),
    ],
    [
      "防御与资源",
      [
        line(
          "闪避 " + v["total.evasion"],
          "护甲 " + v["total.armor"],
          marks(s.armorBoxes),
          "伤害阈值 " + v["total.major"] + " / " + v["total.severe"],
        ),
        line(
          "生命 " + marks(s.hp?.slice(0, s.hpMax)) + " / " + s.hpMax,
          "压力 " +
            marks(s.stress?.slice(0, s.stressMax)) +
            " / " +
            s.stressMax,
        ),
        line(
          "希望 " + s.hope + " / " + (s.hopeMax ?? 6),
          "熟练 " +
            (Array.isArray(s.proficiency)
              ? marks(s.proficiency)
              : s.proficiency),
          "金币 " + marks(s.gold),
        ),
      ].join("\n"),
    ],
    ["希望特性", card?.professionSpecial?.希望特性 ?? ""],
    ["职业特性", card?.description ?? ""],
    [
      "经历",
      s.experience
        .map((name, i) => line(name, s.experienceValues?.[i]))
        .filter(Boolean)
        .join("    "),
    ],
    ["背包", s.inventory.filter(Boolean).join("    ")],
  ];
  for (const [key, title] of Object.entries({
    main: "主武器",
    off: "副武器",
    reserve1: "库存武器一",
    reserve2: "库存武器二",
    armor: "护甲",
  })) {
    rows.push([
      title,
      line(
        ...["name", "use", "damage", "rating", "threshold", "feature"].map(
          (f) => v[key + "." + f],
        ),
      ),
    ]);
  }
  return rows.filter(([, value]) => value.trim());
}

export function genericBack(s: SheetData): Block[] {
  const card = s.cards[0];
  const story =
    s.professionStory ?? createProfessionStory(resolveProfessionThemeId(card) ? card : undefined);
  const modes = storyWritingModes(s);
  const rows: Block[] = [];
  for (const group of ["background", "connections"] as const) {
    if (modes[group] === "questions") {
      rows.push([
        group === "background" ? "背景问题" : "关系问题",
        story[group]
          .map((x) => [x.question, x.answer].filter(Boolean).join("\n"))
          .filter(Boolean)
          .join("\n"),
      ]);
    } else
      rows.push(
        group === "background"
          ? ["背景故事", s.characterBackground ?? ""]
          : ["角色介绍", s.characterAppearance ?? ""],
      );
  }
  const names = [
    "trait",
    "hp",
    "stress",
    "exp",
    "domain",
    "evasion",
    "subclass",
    "prof",
    "multi",
  ];
  for (const tier of [1, 2, 3] as const) {
    const key = `tier${tier}` as const;
    const options = [
      ...upgrades.baseUpgrades,
      ...upgrades.tierSpecificUpgrades[key],
    ];
    rows.push([
      "位阶 " + (tier + 1),
      options
        .map((o) => {
          const slots = Array.from({ length: o.boxCount }, (_, i) =>
            referenceCheckValue(
              `guide.${tier + 1}.${names[o.stateIndex!]}.${i + 1}`,
              s,
            ),
          );
          return (
            marks(slots) +
            "  " +
            o.label.replace("{LEVEL_CAP}", upgrades.tierLevelCaps[key])
          );
        })
        .join("\n"),
    ]);
  }
  return rows;
}

export async function appendix(s: SheetData, key: Group): Promise<Block[]> {
  if (key === "beastForms") {
    const { readBuiltinBeastForms } = await import(
      "@/card/beast-forms/read-model"
    );
    const builtin = await import(
      "@/data/cards/builtin-daggerheart.compiled.json"
    );
    return readBuiltinBeastForms(builtin.default.cards).map((b) => [
      line("位阶 " + b.tier, b.name),
      [b.examples, b.attributes, b.attack, b.advantages, b.traits]
        .filter(Boolean)
        .join("\n"),
    ]);
  }
  if (key === "martialStances") {
    const { MARTIAL_STANCE_RULES, MARTIAL_STANCES } = await import(
      "../martial-stances/catalog"
    );
    return [
      ...MARTIAL_STANCE_RULES.map((r) => [r.title, r.text] as Block),
      ...MARTIAL_STANCES.map(
        (a) => [line("位阶 " + a.tier, a.name), a.effect] as Block,
      ),
    ];
  }
  if (key === "armorTemplate") {
    const a = s.armorTemplate ?? {},
      m = a.scrapMaterials;
    const config = await import(
      "@/components/character-sheet-iknis-sections/upgrade-configs"
    );
    const rows: Block[] = [
      [
        "伊科尼斯武装",
        line(
          a.weaponName,
          a.weaponAttribute &&
            {
              agility: "敏捷",
              strength: "力量",
              finesse: "灵巧",
              instinct: "本能",
              presence: "风度",
              knowledge: "知识",
            }[a.weaponAttribute],
          a.attackRange &&
            {
              melee: "近战",
              near: "邻近",
              close: "近",
              far: "远",
              "very-far": "极远",
            }[a.attackRange],
          a.damageType && { physical: "物理", tech: "科技" }[a.damageType],
          a.customRangeAndDamage,
          a.description,
        ),
      ],
      [
        "强化插槽",
        a.upgradeSlots
          ?.map((x) => marks([x.checked]) + " " + x.text)
          .join("\n") ?? "",
      ],
    ];
    const sets = {
      basic: config.UPGRADE_CONFIGS,
      tier2: config.PRECOMPILED_TIER2_CONFIGS,
      tier3: config.PRECOMPILED_TIER3_CONFIGS,
      tier4: config.PRECOMPILED_TIER4_CONFIGS,
    };
    for (const tier of Object.keys(sets) as (keyof typeof sets)[]) {
      rows.push([
        tier === "basic" ? "基础强化" : "位阶 " + tier.slice(-1),
        sets[tier]
          .map((c) => {
            const state = a.upgrades?.[tier]?.[c.title];
            return (
              marks(
                Array.isArray(state)
                  ? state
                  : Array.from(
                      { length: c.checkboxes ?? 1 },
                      (_, i) => !i && !!state,
                    ),
              ) +
              " " +
              c.title
            );
          })
          .join("\n"),
      ]);
    }
    return [
      ...rows,
      [
        "废料与材料",
        [
          "齿轮 / 线圈 / 电线 / 扳机 / 镜头 / 水晶    " +
            (m?.fragments?.join(" / ") ?? ""),
          "铝 / 铜 / 钴 / 银 / 铂 / 金    " + (m?.metals?.join(" / ") ?? ""),
          "保险丝 / 电路 / 碟片 / 继电器 / 电容器 / 电池    " +
            (m?.components?.join(" / ") ?? ""),
          "遗物    " + (m?.relics?.join("  ") ?? ""),
          "电子币    " + (a.electronicCoins ?? 0),
        ].join("\n"),
      ],
    ];
  }
  const n = s.adventureNotes ?? {},
    c = n.characterProfile ?? {},
    p = n.playerInfo ?? {};
  return [
    [
      "角色档案",
      [
        ["种族", c.race],
        ["年龄", c.age],
        ["性别", c.gender],
        ["身高", c.height],
        ["体重", c.weight],
        ["肤色", c.skinColor],
        ["瞳色", c.eyeColor],
        ["发色", c.hairColor],
        ["出生地", c.birthplace],
        ["信仰", c.faith],
        ["其他", c.otherInfo],
      ]
        .filter(([, value]) => value)
        .map(([title, value]) => title + "  " + value)
        .join("    "),
    ],
    ["玩家信息", line(p.nickname, p.preference, p.activeTime, p.playStyle)],
    ["背景故事", n.backstory ?? ""],
    ["大事记", n.milestones ?? ""],
    [
      "冒险履历",
      n.adventureLog
        ?.map((x) => line(x.name, x.levelRange, x.trauma, x.date))
        .join("\n") ?? "",
    ],
  ];
}
