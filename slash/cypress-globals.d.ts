interface SlashCypressEditor {
  commands: {
    clearContent(): void
  }
}

interface SlashCypressElement {
  editor: SlashCypressEditor
}

interface SlashCypressChain {
  visit(path: string): SlashCypressChain
  get(selector: string): SlashCypressChain
  then(callback: (elements: SlashCypressElement[]) => void): SlashCypressChain
  type(text: string): SlashCypressChain
  should(assertion: string, value?: string): SlashCypressChain
  eq(index: number): SlashCypressChain
  click(): SlashCypressChain
}

declare function context(name: string, callback: () => void): void
declare function before(callback: () => void): void
declare function beforeEach(callback: () => void): void
declare function it(name: string, callback: () => void): void
declare const cy: SlashCypressChain
