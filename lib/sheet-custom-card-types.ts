import { z } from "zod";

/**
 * 自定义卡牌表单数据接口
 */
export interface SheetCustomCardFormData {
  name: string;
  realType: string;
  description?: string;
  imageUrl?: string;
  cardSelectDisplay?: {
    item1?: string;
    item2?: string;
    item3?: string;
    item4?: string;
  };
}

/**
 * 自定义卡牌表单验证 Schema
 */
export const customCardFormSchema = z.object({
  name: z.string().trim().min(1, "卡牌名称不能为空").max(120, "卡牌名称最多120个字符"),
  realType: z.string().trim().max(50, "卡牌类型最多50个字符"),
  level: z.string().regex(/^\d*$/, "请输入非负整数").optional(),
  recall: z.string().regex(/^\d*$/, "请输入非负整数").optional(),
  description: z.string().max(20000, "描述最多20000个字符").optional(),
  imageUrl: z
    .string()
    .refine(value => !value || /^https?:\/\/[^\s]+$/i.test(value) || /^\/?[\w.-]+\/[^\s:]+$/.test(value), "请输入 HTTP(S) URL 或已有卡图路径")
    .optional()
    .or(z.literal("")),
  cardSelectDisplay: z
    .object({
      item1: z.string().max(100, "显示项最多100个字符").optional(),
      item2: z.string().max(100, "显示项最多100个字符").optional(),
      item3: z.string().max(100, "显示项最多100个字符").optional(),
      item4: z.string().max(100, "显示项最多100个字符").optional(),
    })
    .optional(),
});

/**
 * Zod 推断的表单类型
 */
export type CustomCardFormValues = z.infer<typeof customCardFormSchema>;
