import { useSheetStore } from "@/lib/sheet-store"
import type { SheetData } from "@/lib/sheet-data"
import { createProfessionStory, normalizeProfessionStory } from "@/character/profession-setup/story"
import { Panel, ProfessionTitle } from "../layout/daggerheart-paper"
import { ImageUploadCrop } from "../ui/image-upload-crop"

export function DaggerheartStory({ sheet }: { sheet: SheetData }) {
  const update = useSheetStore(state => state.setSheetData)
  const card = sheet.cards?.[0]
  const story = normalizeProfessionStory(sheet.professionStory) ?? createProfessionStory(card)
  return <>
    <header className="dh-back-header">
      <strong><ProfessionTitle card={card} name={sheet.professionRef?.name} /></strong>
      <span>{sheet.name}</span>
      <b>角色头像、背景与关系</b>
    </header>
    <div className="dh-guide">
      <ImageUploadCrop currentImage={sheet.characterImage} width="9rem" height="9rem"
        placeholder={{ title: "角色图像", subtitle: "点击上传" }}
        inputId="character-image-upload" onImageChange={characterImage => update({ characterImage })} />
      <Panel title="初始物品">
        <p>一支火把、50 英尺长的绳索、基本补给品。</p>
        <p>一瓶次级治疗药水或一瓶次级耐力药水。</p>
        <p>{card?.professionSpecial?.["起始物品"]}</p>
      </Panel>
      <Panel title="角色形象">
        <textarea aria-label="角色形象" placeholder="外貌、衣着、性格与习惯" value={sheet.characterAppearance ?? ""}
          onChange={event => update({ characterAppearance: event.target.value })} />
      </Panel>
    </div>
    <div className="dh-stories">
      {(["background", "connections"] as const).map(group => {
        const background = group === "background"
        const field = background ? "characterBackground" : "characterMotivation"
        const mode = background ? "backgroundMode" : "connectionsMode"
        const questions = story[mode] ? story[mode] === "questions" : !sheet[field]
        const title = background ? "背景问题" : "关系"
        return <Panel key={group} title={questions ? title : background ? "背景故事" : "关系与冒险笔记"}>
          <button className="print:hidden" type="button" onClick={() => update({
            professionStory: { ...story, [mode]: questions ? (background ? "free" : "profile") : "questions" }
          })}>{questions ? "自由写作" : "切换问答"}</button>
          {questions ? story[group].map((entry, index) =>
            <div key={index}>
              {(["question", "answer"] as const).map(key => (
                <textarea key={key} rows={2} aria-label={`${title} ${index + 1} ${key === "question" ? "问题" : "回答"}`}
                  placeholder={key === "question" ? "填写问题" : "填写回答"} value={entry[key]}
                  onChange={event => update({ professionStory: {
                    ...story, [group]: story[group].map((item, i) =>
                      i === index ? { ...item, [key]: event.target.value } : item)
                  } })} />
              ))}
            </div>
          ) : <textarea rows={13} aria-label={background ? "背景故事" : "关系与冒险笔记"}
            value={sheet[field] ?? ""} onChange={event => update({ [field]: event.target.value })} />}
        </Panel>
      })}
    </div>
  </>
}
