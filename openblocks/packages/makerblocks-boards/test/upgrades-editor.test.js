/**
 * The editor chain (docs/design-project-upgrades.md): steps for the blocks every project shares raise the editor
 * format. The editor has no step of its own yet, so `editor-upgrades.json` is replaced here by one with a test step
 * from format 1 to 2.
 */
import { describe, expect, test, vi } from 'vitest'
import { EDITOR_FORMAT, upgradeProject, upgradeSprite } from '../src/upgrades.ts'

vi.mock('../src/editor-upgrades.json', () => ({
  default: {
    upgradesVersion: 1,
    steps: [
      {
        from: 1,
        to: 2,
        description: 'test step: old_reporter becomes new_reporter',
        rules: [{ rule: 'renameOpcode', from: 'old_reporter', to: 'new_reporter' }],
      },
    ],
  },
}))

const reporter = { opcode: 'old_reporter', next: null, parent: null, inputs: {}, fields: {}, topLevel: true }
const project = (extra = {}) => ({
  targets: [{ isStage: true, name: 'Stage', blocks: { r: { ...reporter } } }],
  meta: { semver: '3.0.0', vm: '15.1.1', agent: 'test' },
  ...extra,
})
const device = { deviceId: 'makerblocks', type: 'makerblocks', blocksVersion: 2 }
const C3 = { deviceId: 'makerblocks', blocksVersion: 2, upgrades: null }
const steps = (report) => report.applied.map((a) => `${a.scope} ${a.from}->${a.to}`)

describe('the editor chain', () => {
  test('each editor step raises the editor format', () => {
    expect(EDITOR_FORMAT).toBe(2)
  })

  test('a project stamped at format 1 runs the step and is stamped with the new format', () => {
    const report = upgradeProject(project({ device, makerblocks: { format: 1 } }), C3)
    expect(steps(report)).toEqual(['editor 1->2'])
    expect(report.project.targets[0].blocks.r.opcode).toBe('new_reporter')
    expect(report.project.makerblocks.format).toBe(2)
  })

  test('a project at the current format runs nothing', () => {
    const report = upgradeProject(project({ device, makerblocks: { format: 2 } }), C3)
    expect(report.applied).toEqual([])
    expect(report.project.targets[0].blocks.r.opcode).toBe('old_reporter')
  })

  test('a plain Scratch project (unstamped) runs the editor steps and stays unstamped', () => {
    const report = upgradeProject(project())
    expect(steps(report)).toEqual(['editor 1->2'])
    expect(report.to).toEqual({ format: 0, blocksVersion: null })
    expect(report.project.makerblocks).toBeUndefined()
  })

  test('an unstamped sprite runs the editor steps', () => {
    const report = upgradeSprite({ name: 'Sprite2', blocks: { r: { ...reporter } } }, C3)
    expect(steps(report)).toEqual(['editor 1->2'])
    expect(report.project.blocks.r.opcode).toBe('new_reporter')
  })
})
