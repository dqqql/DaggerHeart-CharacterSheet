/**
 * HTML导入器 - 从导出的HTML文件中安全提取角色数据
 * 
 * 功能：
 * 1. 从HTML文件中提取嵌入的JSON数据
 * 2. 安全地解析和验证数据
 * 3. 避免DOM解析和JavaScript执行
 * 4. 提供数据完整性验证
 */

import { HTML_IMPORT_LIMIT, HTML_SIZE_WARNING } from "@/character/storage/html-size"
import { SheetData } from './sheet-data'
import { validateAndProcessCharacterData, ValidationResult } from './character-data-validator'
import { StandardCard } from '@/card/card-types'

interface ImportResult {
    success: boolean
    data?: SheetData
    error?: string
    importHint?: ValidationResult["importHint"]
    warnings?: string[]
    metadata?: {
        exportTime?: string
        filename?: string
        version?: string
        exporter?: string
    }
}

/**
 * 从HTML文件内容中提取JSON数据的正则表达式
 * 匹配嵌入在script标签中的window.characterData赋值
 */
// Find the matching closing brace without executing old files. Text fields can
// contain nested JSON, escaped quotes and the literal sequence "};".
function readEmbeddedJSON(html: string) {
    const assignment = /window\.characterData\s*=\s*(?=\{)/g
    if (!assignment.exec(html)) return null
    const start = assignment.lastIndex
    let depth = 0
    let quoted = false
    for (let i = start; i < html.length; i++) {
        const c = html[i]
        if (quoted && c === "\\") { i++; continue }
        if (c === '"') quoted = !quoted
        if (quoted) continue
        if (c === "{") depth++
        if (c === "}" && --depth === 0) return html.slice(start, i + 1)
    }
    return null
}

/**
 * 从HTML内容中提取元数据信息
 */
function extractMetadata(htmlContent: string): ImportResult['metadata'] {
    const metadata: ImportResult['metadata'] = {}

    // 提取标题中的信息
    const titleMatch = htmlContent.match(/<title>(.*?)<\/title>/i)
    if (titleMatch) {
        metadata.filename = titleMatch[1]
    }

    // 提取导出时间
    const exportTimeMatch = htmlContent.match(/HTML导出时间：([\d\-\/:\s]+)</i)
    if (exportTimeMatch) {
        metadata.exportTime = exportTimeMatch[1]
    }

    // 提取版本信息（如果有的话）
    const versionMatch = htmlContent.match(/data-version="([^"]+)"/i)
    if (versionMatch) {
        metadata.version = versionMatch[1]
    }

    // 提取导出器信息
    const exporterMatch = htmlContent.match(/data-exporter="([^"]+)"/i)
    if (exporterMatch) {
        metadata.exporter = exporterMatch[1]
    }

    return metadata
}

/**
 * 安全地从HTML字符串中提取角色数据
 * 不进行DOM解析，不执行JavaScript代码
 */
export function extractCharacterDataFromHTML(htmlContent: string): ImportResult {
    try {
        console.log('[HTML Import] 开始从HTML中提取角色数据...')

        // 1. 检查HTML内容基本格式
        if (!htmlContent || typeof htmlContent !== 'string') {
            return {
                success: false,
                error: 'HTML内容无效或为空'
            }
        }

        // 2. 检查是否是我们导出的HTML文件
        if (!htmlContent.includes('window.characterData') ||
            !htmlContent.includes('Daggerheart') ||
            !htmlContent.includes('data-exporter="daggerheart-character-sheet"')) {
            return {
                success: false,
                error: '这不是有效的Daggerheart角色卡HTML文件'
            }
        }

        // 3. 提取元数据
        const metadata = extractMetadata(htmlContent)

        // 4. 使用正则表达式提取JSON数据
        const embedded = readEmbeddedJSON(htmlContent)
        if (!embedded) {
            return {
                success: false,
                error: '未找到角色数据，HTML文件可能已损坏'
            }
        }

        // 5. 解析JSON数据
        let characterData: any
        try {
            characterData = JSON.parse(embedded)
        } catch (parseError) {
            return {
                success: false,
                error: `JSON解析失败: ${parseError instanceof Error ? parseError.message : '未知错误'}`
            }
        }

        // 6. 使用通用验证函数验证和处理数据
        const validation = validateAndProcessCharacterData(characterData, 'html')
        
        if (!validation.valid) {
            return {
                success: false,
                importHint: validation.importHint,
                error: validation.error
            }
        }

        console.log('[HTML Import] 角色数据提取成功:', validation.data?.name)

        return {
            success: true,
            data: validation.data,
            warnings: validation.warnings,
            metadata
        }

    } catch (error) {
        console.error('[HTML Import] 提取失败:', error)
        return {
            success: false,
            error: `提取失败: ${error instanceof Error ? error.message : '未知错误'}`
        }
    }
}

/**
 * 清理和标准化数据
 */
function cleanAndNormalizeData(data: any): SheetData {
    // 使用通用验证器的处理逻辑
    const validation = validateAndProcessCharacterData(data, 'html')
    return validation.data || data
}

/**
 * 验证卡牌对象是否有效
 */
function isValidCard(card: any): card is StandardCard {
    return card &&
        typeof card === 'object' &&
        typeof card.id === 'string' &&
        typeof card.name === 'string' &&
        card.type !== undefined
}

/**
 * 从文件对象中读取HTML内容并提取角色数据
 */
export async function importCharacterFromHTMLFile(file: File): Promise<ImportResult> {
    try {
        console.log('[HTML Import] 开始读取HTML文件:', file.name)

        // 检查文件类型
        if (!file.name.toLowerCase().endsWith('.html') && file.type !== 'text/html') {
            return {
                success: false,
                error: '请选择HTML文件'
            }
        }

        // 检查文件大小（防止过大的文件）
        if (file.size > HTML_IMPORT_LIMIT) {
            return {
                success: false,
                error: HTML_SIZE_WARNING
            }
        }

        // 读取文件内容
        const htmlContent = await readFileAsText(file)

        // 提取角色数据
        const result = extractCharacterDataFromHTML(htmlContent)

        if (result.success && result.metadata) {
            result.metadata.filename = file.name
        }

        return result

    } catch (error) {
        console.error('[HTML Import] 文件读取失败:', error)
        return {
            success: false,
            error: `文件读取失败: ${error instanceof Error ? error.message : '未知错误'}`
        }
    }
}

/**
 * 将文件读取为文本
 */
function readFileAsText(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()

        reader.onload = (event) => {
            if (typeof event.target?.result === 'string') {
                resolve(event.target.result)
            } else {
                reject(new Error('文件读取结果不是字符串'))
            }
        }

        reader.onerror = () => {
            reject(new Error('文件读取失败'))
        }

        reader.readAsText(file, 'utf-8')
    })
}
