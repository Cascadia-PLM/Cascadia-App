// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    doneButton: 'Get Started',
    nextButton: 'Next',
    previousButton: 'Previous',
    welcomeTitle: 'Welcome to Cascadia PLM',
    welcomeDescription:
      "Let's take a quick tour of the key features to help you get started with your product lifecycle management.",
    sidebarTitle: 'Navigation Sidebar',
    sidebarDescription:
      'This is your main navigation. Access all major sections of the PLM system from here. You can pin it open or collapse it to save space.',
    partsTitle: 'Parts Library',
    partsDescription:
      'Manage your parts catalog here. Create, view, and organize mechanical, electrical, and software components with full revision history.',
    documentsTitle: 'Document Control',
    documentsDescription:
      'Store and manage engineering documents with version control. Link documents to parts, requirements, and change orders.',
    changeOrdersTitle: 'Engineering Changes',
    changeOrdersDescription:
      "This is Cascadia's signature feature: ECO-as-Branch. Each Engineering Change Order creates an isolated branch for parallel development, then merges changes back when approved.",
    programsAndDesignsTitle: 'Programs & Designs',
    programsAndDesignsDescription:
      'Organize your work by Programs (permission boundaries) and Designs (version containers). This hierarchy keeps your engineering data structured.',
    searchTitle: 'Enterprise Search',
    searchDescription:
      'Quickly find any item across the entire system. Search parts, documents, requirements, and change orders. Use Ctrl+K (Cmd+K on Mac) for quick access.',
    dashboardTitle: 'Dashboard Overview',
    dashboardDescription:
      'Your dashboard shows key metrics at a glance: total parts, designs, requirements, and active change orders. Click any card to dive into that section.',
    profileTitle: 'Your Profile',
    profileDescription:
      'Access your profile settings, preferences, and logout from here. You can also switch themes using the toggle nearby.',
    readyTitle: "You're Ready!",
    readyDescription:
      "That's the basics! Start by exploring the Parts library or creating your first Design. You can restart this tour anytime from the help button in the header.",
  },
  'zh-CN': {
    doneButton: '开始使用',
    nextButton: '下一步',
    previousButton: '上一步',
    welcomeTitle: '欢迎使用 Cascadia PLM',
    welcomeDescription:
      '让我们快速了解关键功能，帮助你开始使用产品生命周期管理。',
    sidebarTitle: '导航侧边栏',
    sidebarDescription:
      '这是你的主导航。可在这里访问 PLM 系统的所有主要模块。你可以固定展开或收起以节省空间。',
    partsTitle: '零件库',
    partsDescription:
      '在这里管理你的零件目录。创建、查看并组织机械、电气和软件组件，保留完整的修订历史。',
    documentsTitle: '文档管理',
    documentsDescription:
      '存储并管理带版本控制的工程文档。将文档关联到零件、需求和工程变更单。',
    changeOrdersTitle: '工程变更',
    changeOrdersDescription:
      '这是 Cascadia 的标志性功能：ECO-as-Branch。每个工程变更单都会创建一个隔离分支以支持并行开发，在审批通过后将更改合并回来。',
    programsAndDesignsTitle: '项目与设计空间',
    programsAndDesignsDescription:
      '按项目（权限边界）和设计空间（版本容器）组织工作。这一层级结构让你的工程数据保持有序。',
    searchTitle: '全局搜索',
    searchDescription:
      '在整个系统中快速查找任意对象。搜索零件、文档、需求和工程变更单。使用 Ctrl+K（Mac 上为 Cmd+K）快速访问。',
    dashboardTitle: '仪表盘概览',
    dashboardDescription:
      '仪表盘一目了然地展示关键指标：零件、设计空间、需求和活跃工程变更单的总数。点击任意卡片可进入对应模块。',
    profileTitle: '个人资料',
    profileDescription:
      '在这里访问个人资料设置、偏好和退出登录。也可以使用旁边的开关切换主题。',
    readyTitle: '准备就绪！',
    readyDescription:
      '以上就是基础内容！现在可以开始浏览零件库或创建你的第一个设计空间。你可以随时通过页头中的帮助按钮重新开始本教程。',
  },
} as const

export const tour_i18n_namespace = bundle('tour', messages)

declare global {
  interface I18nResources {
    tour: typeof messages.en
  }
}
