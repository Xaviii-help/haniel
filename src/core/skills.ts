export type SkillStatus = 'equipped' | 'available' | 'sealed'

export interface Skill {
  id: 'analysis' | 'retrieval' | 'web' | 'memory' | 'calculation' | 'reasoning' | 'diagnostics'
  name: string
  jp: string
  /** one kanji used as the skill's sigil */
  symbol: string
  description: string
  /** what HANIEL's server actually supports right now */
  status: SkillStatus
}

// Statuses reflect this install: the orchestrator agent with only web_search enabled,
// /api/research available, memory backend not installed (checked live when used).
export const SKILLS: Skill[] = [
  {
    id: 'analysis', name: 'Analysis', jp: '解析', symbol: '解',
    description: 'Breaks a question into parts and examines each one before answering.',
    status: 'equipped',
  },
  {
    id: 'retrieval', name: 'Information Retrieval', jp: '情報検索', symbol: '索',
    description: 'Deep Research: several rounds of searching and reading, then a report with sources.',
    status: 'available',
  },
  {
    id: 'web', name: 'Web Search', jp: '網羅探査', symbol: '網',
    description: 'Searches the internet when a question needs current information.',
    status: 'equipped',
  },
  {
    id: 'memory', name: 'Memory', jp: '記憶', symbol: '憶',
    description: 'Long-term memory of facts and documents across conversations.',
    status: 'available',
  },
  {
    id: 'calculation', name: 'Calculation', jp: '演算', symbol: '算',
    description: 'Exact arithmetic with a calculator, used by the Analytical agent.',
    status: 'equipped',
  },
  {
    id: 'reasoning', name: 'Reasoning', jp: '思考加速', symbol: '理',
    description: 'Step-by-step thinking by the local core model before it commits to an answer.',
    status: 'equipped',
  },
  {
    id: 'diagnostics', name: 'System Diagnostics', jp: '自己診断', symbol: '診',
    description: 'Checks the server, the core model and the live statistics right now.',
    status: 'available',
  },
]
