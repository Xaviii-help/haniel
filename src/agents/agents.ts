// HANIEL's specialised agents. HANIEL gives them work and is the only one who talks to the user.
import type { Permission } from './skills'

export type AgentId = 'research' | 'coding' | 'analytical' | 'memory' | 'system' | 'creative'
export interface Agent {
  id: AgentId
  name: string
  jp: string
  symbol: string
  description: string
  /** the only skills it may use; everything else is refused */
  permissions: Permission[]
  /** needs the language model, which this graphics card can run only one request of at a time */
  usesModel: boolean
  /** how it is told to work */
  prompt: string
}

export const AGENTS: Agent[] = [
  { id: 'research', name: 'Research', jp: '探究', symbol: '探', usesModel: true, permissions: ['web'],
    description: 'Searches the web, compares what it finds and notes the sources.',
    prompt: 'You are a research specialist.' },
  { id: 'coding', name: 'Coding', jp: '構築', symbol: '構', usesModel: true, permissions: [],
    description: 'Explains, reviews and debugs code you give it. It cannot open files or run anything.',
    prompt: 'You are a senior programmer. Judge approaches, explain errors and write short, correct code. You cannot open files or run code: never claim you did. Use only functions you are certain exist in that library; if you are unsure of a name, say so instead of inventing one.' },
  { id: 'analytical', name: 'Analytical', jp: '演算', symbol: '算', usesModel: true, permissions: ['calculate'],
    description: 'Breaks problems down, compares options and calculates exactly.',
    prompt: 'You are an analyst. Break the problem down, compare the options, point out contradictions and give a clear conclusion.' },
  { id: 'memory', name: 'Memory', jp: '記憶', symbol: '憶', usesModel: false, permissions: ['memory.read'],
    description: 'Finds what HANIEL already knows in your memory vault. It only reads.',
    prompt: '' },
  { id: 'system', name: 'System', jp: '監視', symbol: '監', usesModel: false, permissions: ['system.read'],
    description: 'Reports the real state of HANIEL\'s server and model. It only reads.',
    prompt: '' },
  { id: 'creative', name: 'Creative', jp: '創造', symbol: '創', usesModel: true, permissions: [],
    description: 'Brainstorms, writes, and designs games and interfaces.',
    prompt: 'You are a creative partner for writing, game design and interfaces. Give specific, original ideas rather than generic ones.' },
]

export const agentById = (id: string): Agent | undefined => AGENTS.find((a) => a.id === id)
