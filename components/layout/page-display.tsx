"use client"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageVisibilityDropdown } from "@/components/ui/page-visibility-dropdown"
import type { PageDefinition } from "@/lib/page-registry"
import type { RuleSetId } from "@/lib/sheet-data"
import { getRuleSetModule } from "@/lib/rulesets/registry"

interface PageDisplayProps {
  isDualPageMode: boolean
  isMobile: boolean
  leftPageId: string
  rightPageId: string
  leftTabValue: string
  rightTabValue: string
  currentTabValue: string
  visibleTabs: PageDefinition[]
  ruleSetId: RuleSetId
  onSetLeftTab: (tabValue: string) => void
  onSetRightTab: (tabValue: string) => void
  onSetCurrentTab: (id: string) => void
  onSwitchToPrevPage: () => void
  onSwitchToNextPage: () => void
}

export function PageDisplay({
  isDualPageMode,
  isMobile,
  leftPageId,
  rightPageId,
  leftTabValue,
  rightTabValue,
  currentTabValue,
  visibleTabs,
  ruleSetId,
  onSetLeftTab,
  onSetRightTab,
  onSetCurrentTab,
  onSwitchToPrevPage,
  onSwitchToNextPage,
}: PageDisplayProps) {
  const showPageSettings = true
  const ruleSet = getRuleSetModule(ruleSetId)
  const keyboardPageNavigation = ruleSet.capabilities.keyboardPageNavigation

  return (
    <div data-dh-reader={ruleSetId === "daggerheart" ? "" : undefined} data-ri-page-display className={`relative w-full mx-auto transition-[opacity,transform] duration-300 ${isDualPageMode && !isMobile ? 'md:max-w-[425mm]' : 'md:max-w-[210mm]'}`}>
      
      {/* 双页模式布局 */}
      {isDualPageMode && !isMobile ? (
        <div className="overflow-x-auto w-full">
          <div className="grid grid-cols-2 gap-1 w-[425mm] mx-auto min-w-[425mm]">
          {/* 左页 */}
          <div className="w-[210mm]">
            <Tabs value={leftTabValue} onValueChange={onSetLeftTab} className="w-[210mm]">
              {/* 左页Tab导航 */}
              <div data-ri-tabs className="w-full overflow-x-auto tabs-container">
                <TabsList className="grid w-full h-10"
                  style={{
                    gridTemplateColumns: `repeat(${visibleTabs.length}, 1fr)${showPageSettings ? " auto" : ""}`
                  }}>
                  {/* 左页tabs */}
                  {visibleTabs.map((tab, index) => (
                    <TabsTrigger
                      key={tab.id}
                      value={tab.id}
                      className="transition-[transform,opacity,color,background-color,box-shadow] duration-200 ease-in-out animate-in slide-in-from-right-2 py-1.5 text-sm"
                      style={{
                        animationDelay: `${index * 50}ms`
                      }}
                    >
                      {tab.label}
                    </TabsTrigger>
                  ))}

                  {/* 页面管理下拉菜单 */}
                  {showPageSettings && <div className="flex items-center justify-center min-w-[44px]">
                    <PageVisibilityDropdown />
                  </div>}
                </TabsList>
              </div>

              {/* 左页Tab内容 */}
              {visibleTabs.map((tab) => {
                const Component = tab.component
                return (
                  <TabsContent data-sheet-tab={tab.id} key={tab.id} value={tab.tabValue || tab.id}>
                    <Component />
                  </TabsContent>
                )
              })}
            </Tabs>
          </div>
          
          {/* 右页 */}
          <div className="w-[210mm]">
            <Tabs value={rightTabValue} onValueChange={onSetRightTab} className="w-[210mm]">
              {/* 右页Tab导航 */}
              <div data-ri-tabs className="w-full overflow-x-auto tabs-container">
                <TabsList className="grid w-full h-10"
                  style={{
                    gridTemplateColumns: `repeat(${visibleTabs.length}, 1fr)${showPageSettings ? " auto" : ""}`
                  }}>
                  {/* 右页tabs */}
                  {visibleTabs.map((tab, index) => (
                    <TabsTrigger
                      key={tab.id}
                      value={tab.id}
                      className="transition-[transform,opacity,color,background-color,box-shadow] duration-200 ease-in-out animate-in slide-in-from-right-2 py-1.5 text-sm"
                      style={{
                        animationDelay: `${index * 50}ms`
                      }}
                    >
                      {tab.label}
                    </TabsTrigger>
                  ))}

                  {/* 页面管理下拉菜单 */}
                  {showPageSettings && <div className="flex items-center justify-center min-w-[44px]">
                    <PageVisibilityDropdown />
                  </div>}
                </TabsList>
              </div>

              {/* 右页Tab内容 */}
              {visibleTabs.map((tab) => {
                const Component = tab.component
                return (
                  <TabsContent data-sheet-tab={tab.id} key={tab.id} value={tab.tabValue || tab.id}>
                    <Component />
                  </TabsContent>
                )
              })}
            </Tabs>
          </div>
        </div>
        </div>
      ) : (
        /* 单页模式布局（原有布局） */
        <Tabs value={currentTabValue} onValueChange={onSetCurrentTab} className="w-[210mm]">
          {/* 支持移动端滚动的Tab容器 */}
          <div data-ri-tabs className="w-full overflow-x-auto tabs-container">
            <TabsList className={`grid w-full ${isMobile ? 'h-12' : 'h-10'}`}
              style={{
                gridTemplateColumns: `repeat(${visibleTabs.length}, 1fr)${showPageSettings ? " auto" : ""}`
              }}>
              {/* 动态渲染可见的tabs - 填满可用空间 */}
              {visibleTabs.map((tab, index) => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  className={`transition-[transform,opacity,color,background-color,box-shadow] duration-200 ease-in-out animate-in slide-in-from-right-2 ${isMobile ? 'py-2.5 text-sm' : 'py-1.5 text-sm'}`}
                  style={{
                    animationDelay: `${index * 50}ms`
                  }}
                >
                  {tab.label}
                </TabsTrigger>
              ))}

              {/* 页面管理下拉菜单 - 固定宽度 */}
              {showPageSettings && <div className="flex items-center justify-center min-w-[44px]">
                <PageVisibilityDropdown />
              </div>}
            </TabsList>
          </div>

          {/* 动态渲染Tab内容 */}
          {visibleTabs.map((tab) => {
            const Component = tab.component
            return (
              <TabsContent data-sheet-tab={tab.id} key={tab.id} value={tab.tabValue || tab.id}>
                <Component />
              </TabsContent>
            )
          })}
        </Tabs>
      )}

      {/* 左侧切换区域 - 仅桌面端单页模式显示 */}
      {!isDualPageMode && !isMobile && (
        <div
          data-ri-page-arrow="previous"
          role={keyboardPageNavigation ? "button" : undefined}
          tabIndex={keyboardPageNavigation ? 0 : undefined}
          aria-label={keyboardPageNavigation ? "上一页" : undefined}
          className="print:hidden hidden md:block absolute -left-20 w-16 flex items-center justify-center cursor-pointer group z-20"
          style={{ top: '48px', bottom: 0 }}
          onClick={onSwitchToPrevPage}
          onKeyDown={keyboardPageNavigation ? (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault()
              onSwitchToPrevPage()
            }
          } : undefined}
          title="上一页 (←) - 循环切换"
        >
          {/* 悬停时显示的背景 */}
          <div className="absolute inset-0 bg-gray-100 opacity-0 group-hover:opacity-50 transition-opacity duration-200 rounded-l-lg"></div>
          {/* 箭头图标 */}
          <div className="relative bg-white shadow-md group-hover:shadow-lg p-2 rounded-full opacity-60 group-hover:opacity-100 transition-[transform,opacity,box-shadow] duration-200 group-hover:scale-110 group-active:scale-90">
            <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </div>
        </div>
      )}

      {/* 右侧切换区域 - 仅桌面端单页模式显示 */}
      {!isDualPageMode && !isMobile && (
        <div
          data-ri-page-arrow="next"
          role={keyboardPageNavigation ? "button" : undefined}
          tabIndex={keyboardPageNavigation ? 0 : undefined}
          aria-label={keyboardPageNavigation ? "下一页" : undefined}
          className="print:hidden hidden md:block absolute -right-20 w-16 flex items-center justify-center cursor-pointer group z-20"
          style={{ top: '48px', bottom: 0 }}
          onClick={onSwitchToNextPage}
          onKeyDown={keyboardPageNavigation ? (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault()
              onSwitchToNextPage()
            }
          } : undefined}
          title="下一页 (→) - 循环切换"
        >
          {/* 悬停时显示的背景 */}
          <div className="absolute inset-0 bg-gray-100 opacity-0 group-hover:opacity-50 transition-opacity duration-200 rounded-r-lg"></div>
          {/* 箭头图标 */}
          <div className="relative bg-white shadow-md group-hover:shadow-lg p-2 rounded-full opacity-60 group-hover:opacity-100 transition-[transform,opacity,box-shadow] duration-200 group-hover:scale-110 group-active:scale-90">
            <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </div>
        </div>
      )}

    </div>
  )
}
