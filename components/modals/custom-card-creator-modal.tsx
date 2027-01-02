"use client"

import React, { useEffect, useState, useCallback } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Reorder } from "framer-motion"
import { BaseCardModal } from "./base/BaseCardModal"
import { ModalHeader } from "./base/ModalHeader"
import { Button } from "@/components/ui/button"
import { confirm } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { reviseHeldCard } from "@/lib/held-card"
import { CardSource, ExtendedStandardCard } from "@/card/card-types"
import { generateSheetCustomCardId } from "@/lib/sheet-custom-card-utils"
import {
  customCardFormSchema,
  type CustomCardFormValues,
} from "@/lib/sheet-custom-card-types"
import { getCardDisplay } from "@/lib/card-display"
import { useCardFormPreview } from "@/hooks/use-card-form-preview"
import { PreviewPanel } from "./custom-card-creator-modal/PreviewPanel"
import MarkdownEditor from "@/components/ui/markdown-editor"

interface CustomCardCreatorModalProps {
  isOpen: boolean
  onClose: () => void
  onCreate: (card: ExtendedStandardCard) => void
  characterId: string
  editCard?: ExtendedStandardCard
}

export function CustomCardCreatorModal({
  isOpen,
  onClose,
  onCreate,
  characterId,
  editCard,
}: CustomCardCreatorModalProps) {
  const [currentCardId, setCurrentCardId] = useState<string>("")
  const [previewMode, setPreviewMode] = useState<'image' | 'selectable'>('image')
  const [tags, setTags] = useState<string[]>([])
  const [initialTags, setInitialTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState("")
  const maxTags = editCard?.type === "domain" ? 2 : 3

  const form = useForm<CustomCardFormValues>({
    resolver: zodResolver(customCardFormSchema),
    defaultValues: {
      name: "",
      realType: "",
      description: "",
      imageUrl: "",
      cardSelectDisplay: {
        item1: "",
        item2: "",
        item3: "",
        item4: "",
      },
    },
  })

  // 监听所有表单字段变化
  const formValues = form.watch()

  // 使用预览 Hook
  const { previewCard } = useCardFormPreview(formValues, currentCardId, tags)

  // 打开模态框时生成新ID
  useEffect(() => {
    if (isOpen) {
      const newId = generateSheetCustomCardId(characterId)
      setCurrentCardId(newId)
      const display = editCard && getCardDisplay(editCard)
      form.reset(editCard ? {
        name: editCard.name,
        realType: editCard.variantSpecial?.realType ?? editCard.type,
        description: editCard.description ?? "",
        imageUrl: editCard.imageUrl ?? "",
        level: display?.level?.toString() ?? "",
        recall: display?.recallCost?.toString() ?? "",
      } : undefined)
      const loadedTags = display ? display.tags.slice(0, editCard?.type === "domain" ? 2 : 3) : []
      setTags(loadedTags)
      setInitialTags(loadedTags)
      setTagInput("")
    }
  }, [isOpen, characterId, form, editCard])

  const addTag = () => {
    const trimmed = tagInput.trim()
    if (trimmed && tags.length < maxTags && !tags.includes(trimmed)) {
      setTags([...tags, trimmed])
      setTagInput("")
    }
  }

  const removeTag = (tagToRemove: string) => {
    setTags(tags.filter((tag) => tag !== tagToRemove))
  }

  const handleClose = useCallback(async () => {
    // 检测是否有未保存的内容
    const tagsChanged =
      tags.length !== initialTags.length ||
      tags.some((tag, index) => tag !== initialTags[index])
    const formHasContent = form.formState.isDirty || tagsChanged

    if (formHasContent) {
      const confirmed = await confirm({
        title: "放弃未保存的卡牌",
        description: "关闭将丢失未保存的卡牌，确定要关闭吗？",
        confirmText: "关闭",
        variant: "destructive",
      })
      if (confirmed) {
        form.reset()
        onClose()
      }
    } else {
      onClose()
    }
  }, [form, onClose, tags, initialTags])

  const onSubmit = (data: CustomCardFormValues) => {
    const level = data.level ? Number(data.level) : undefined
    const recall = data.recall ? Number(data.recall) : undefined
    if (editCard) {
      onCreate(reviseHeldCard(editCard, { name: data.name, description: data.description,
        imageUrl: data.imageUrl, realType: data.realType, level, recall, tags }))
      return
    }
    const card: ExtendedStandardCard = {
      standarized: true,
      id: currentCardId,
      name: data.name,
      type: "variant",
      class: "",
      level,
      description: data.description || "",
      imageUrl: data.imageUrl || "",
      hasLocalImage: false,
      cardSelectDisplay: {
        item1: tags[0] || "",
        item2: tags[1] || "",
        item3: tags[2] || "",
        item4: recall === undefined ? "" : "RC." + recall,
      },
      variantSpecial: {
        realType: data.realType,
        subCategory: "",
      },
      source: CardSource.ADHOC,
      batchId: undefined,
      batchName: undefined,
    }

    onCreate(card)
    form.reset()
    setTags([])
    setTagInput("")
  }

  return (
    <BaseCardModal
      isOpen={isOpen}
      onClose={handleClose}
      size="xl"
      header={
        <ModalHeader
          title={editCard ? "编辑当前卡片" : "创建自定义卡牌"}
          subtitle="仅保存到当前角色，不影响公共卡库"
          onClose={handleClose}
        />
      }
      closeOnEscape={false}
      closeOnOverlayClick={false}
    >
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* 左侧编辑区 */}
        <div className="w-full lg:w-2/5 overflow-y-auto bg-white p-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>卡牌名称 *</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="输入卡牌名称"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="realType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>卡牌类型（可选）</FormLabel>
                  <FormControl>
                    <Input
                      disabled={!!editCard && editCard.type !== "variant"}
                      placeholder="例如：武器、技能、物品"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-2 gap-3">
              <label>等级<Input inputMode="numeric" {...form.register("level")} /></label>
              <label>回想费用<Input inputMode="numeric" {...form.register("recall")} /></label>
            </div>

            {/* 简略信息 */}
            <div className="space-y-3">
              <FormLabel>简略信息（最多{maxTags}个）</FormLabel>

                {/* 已添加的标签 */}
                {tags.length > 0 && (
                  <Reorder.Group
                    axis="x"
                    values={tags}
                    onReorder={setTags}
                    className="flex flex-wrap gap-2"
                  >
                    {tags.map((tag) => (
                      <Reorder.Item
                        key={tag}
                        value={tag}
                        className="inline-flex items-center gap-2 px-3 py-1.5 bg-blue-100 text-blue-800 rounded-full text-sm cursor-grab active:cursor-grabbing"
                      >
                        <span className="select-none">{tag}</span>
                        <button
                          type="button"
                          onClick={() => removeTag(tag)}
                          className="hover:text-blue-900"
                        >
                          ×
                        </button>
                      </Reorder.Item>
                    ))}
                  </Reorder.Group>
                )}

              {/* 添加新标签 */}
              {tags.length < maxTags && (
                <div className="flex gap-2">
                  <Input
                    placeholder="输入标签内容"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        addTag()
                      }
                    }}
                  />
                  <Button
                    type="button"
                    onClick={addTag}
                    variant="outline"
                    disabled={!tagInput.trim()}
                  >
                    添加
                  </Button>
                </div>
              )}
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>描述</FormLabel>
                  <FormControl>
                    <MarkdownEditor
                      value={field.value}
                      onChange={field.onChange}
                      placeholder="输入卡牌描述，支持Markdown格式"
                      height={120}
                      preview="edit"
                      hideToolbar={false}
                    />
                  </FormControl>
                  <div className="text-sm text-muted-foreground">
                    支持Markdown格式，可以使用 *__关键词__* 或 ***标题*** 来标记重要信息
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="imageUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>图片 URL（可选）</FormLabel>
                  <FormControl>
                    <Input
                      type="text"
                      placeholder="https://example.com/image.png"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

              {/* 按钮 */}
              <div className="flex justify-end gap-3 pt-4 border-t">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClose}
                >
                  取消
                </Button>
                <Button
                  type="submit"
                  className="bg-blue-500 hover:bg-blue-600 text-white"
                >
                  {editCard ? "保存副本" : "创建卡牌"}
                </Button>
              </div>
            </form>
          </Form>
        </div>

        {/* 右侧预览区 */}
        <div className="w-full lg:w-3/5 overflow-y-auto bg-gray-50 p-8 border-l border-gray-200">
          <PreviewPanel
            previewCard={previewCard}
            viewMode={previewMode}
            onViewModeChange={setPreviewMode}
          />
        </div>
      </div>
    </BaseCardModal>
  )
}
