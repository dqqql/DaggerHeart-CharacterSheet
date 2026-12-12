import { useRef } from "react"
import { useSheetStore } from "@/lib/sheet-store"
import type { SheetData } from "@/lib/sheet-data"
import { createProfessionStory, normalizeProfessionStory, storyWritingModes } from "@/character/profession-setup/story"
import { DaggerheartTypeface, ProfessionTitle } from "../layout/daggerheart-paper"
import { ImageUploadCrop } from "../ui/image-upload-crop"

export function DaggerheartStory({ sheet }: { sheet: SheetData }) {
  const update = useSheetStore(state => state.setSheetData)
  const appearance = useRef<HTMLTextAreaElement>(null)
  const card = sheet.cards?.[0]
  const story = normalizeProfessionStory(sheet.professionStory) ?? createProfessionStory(card)
  const modes = storyWritingModes({ ...sheet, professionStory: story })
  // Older sheets used the right column for motivation alone.
  const profile = modes.connections === "profile" || (!story.connectionsMode && !!sheet.characterMotivation?.trim())

  function changeMode(background: boolean, questions: boolean) {
    update({ professionStory: background
      ? { ...story, backgroundMode: questions ? "questions" : "free" }
      : { ...story, connectionsMode: questions ? "questions" : "profile" }
    })
  }

  return <>
    <DaggerheartTypeface />
    <header className="dh-back-header">
      <strong><ProfessionTitle card={card} name={sheet.professionRef?.name} /></strong>
      <p>角色头像、背景与关系</p>
    </header>
    <div className="dh-guide">
      <div>
        <h3>角色头像</h3>
        <ImageUploadCrop currentImage={sheet.characterImage} width="45mm" height="45mm" className="dh-portrait"
          placeholder={{ title: "角色头像", subtitle: "点击上传" }}
          inputId="character-image-upload" onImageChange={characterImage => update({ characterImage })} />
      </div>
      <div className="dh-items">
        <h3>初始物品</h3>
        <p>一支火把、50 英尺长的绳索、基本补给品。</p>
        <p>一瓶次级治疗药水或一瓶次级耐力药水。</p>
        <p>{card?.professionSpecial?.["起始物品"]}</p>
      </div>
      <div>
        <h3>角色形象</h3>
        <p className="print:hidden">描述角色的外貌、衣着、性格与习惯。下方的背景与关系问题可改写，也可以切换为自由背景和角色介绍。</p>
        <button className="print:hidden" type="button" onClick={() => {
          changeMode(false, false)
          requestAnimationFrame(() => appearance.current?.focus())
        }}>填写角色介绍</button>
        <div className="hidden print:block whitespace-pre-wrap">{sheet.characterAppearance}</div>
      </div>
    </div>
    <div className="dh-stories">
      {(["background", "connections"] as const).map(group => {
        const background = group === "background"
        const questions = background ? modes.background === "questions" : !profile
        const title = background ? "背景问题" : "关系"
        const alternate = background ? "自由写作" : "角色介绍"
        return <section key={group} aria-label={title}>
          <header>
            <h3>{questions ? title : background ? "背景故事" : alternate}</h3>
            <select className="print:hidden" aria-label={title + "模式"} value={questions ? "questions" : "writing"}
              onChange={event => changeMode(background, event.target.value === "questions")}>
              <option value="questions">{background ? "职业问题" : "关系问题"}</option>
              <option value="writing">{alternate}</option>
            </select>
          </header>
          {questions ? <>
            <p className="print:hidden">问题只是灵感提示，可改写，也可切换成连续自由写作。</p>
            {story[group].map((entry, index) =>
              <div className="dh-answer" key={index}>
                {(["question", "answer"] as const).map(key => (
                  <textarea key={key} rows={key === "question" ? 2 : 3} aria-label={`${title} ${index + 1} ${key === "question" ? "问题" : "回答"}`}
                    placeholder={key === "question" ? "填写问题" : "填写回答…"} value={entry[key]}
                    onChange={event => update({ professionStory: {
                      ...story, [group]: story[group].map((item, i) =>
                        i === index ? { ...item, [key]: event.target.value } : item)
                    } })} />
                ))}
              </div>
            )}
          </> : background ? (
            <textarea rows={20} aria-label="背景故事" value={sheet.characterBackground ?? ""}
              onChange={event => update({ characterBackground: event.target.value })} />
          ) : <>
            <textarea className="print:hidden" rows={10} ref={appearance} aria-label="角色形象" placeholder="外貌、衣着、性格与习惯"
              value={sheet.characterAppearance ?? ""} onChange={event => update({ characterAppearance: event.target.value })} />
            <h3>关系与冒险笔记</h3>
            <textarea rows={9} aria-label="关系与冒险笔记" value={sheet.characterMotivation ?? ""}
              onChange={event => update({ characterMotivation: event.target.value })} />
          </>}
        </section>
      })}
    </div>
  </>
}
