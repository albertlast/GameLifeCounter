import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import RollingNumber from '../RollingNumber.vue'

describe('RollingNumber', () => {
  it('contains exactly the current number, also right after a change', async () => {
    const wrapper = mount(RollingNumber, { props: { value: 20 } })
    expect(wrapper.text()).toBe('20')

    await wrapper.setProps({ value: 19 })
    expect(wrapper.text()).toBe('19')

    await wrapper.setProps({ value: -3 })
    expect(wrapper.text()).toBe('−3')
  })

  it('does not animate on first render', () => {
    expect(
      mount(RollingNumber, { props: { value: 20 } })
        .find('.roll__cell--moved')
        .exists(),
    ).toBe(false)
  })

  it('rolls only the digits that changed, in the direction of the change', async () => {
    const wrapper = mount(RollingNumber, { props: { value: 23 } })

    await wrapper.setProps({ value: 24 })
    const cells = wrapper.findAll('.roll__cell')
    expect(cells[0].classes()).not.toContain('roll__cell--moved')
    expect(cells[1].classes()).toContain('roll__cell--moved')
    expect(cells[1].attributes('data-previous')).toBe('3')
    expect(wrapper.attributes('data-direction')).toBe('up')

    await wrapper.setProps({ value: 22 })
    expect(wrapper.attributes('data-direction')).toBe('down')
  })

  it('lines digits up from the right when the length changes', async () => {
    const wrapper = mount(RollingNumber, { props: { value: 110 } })

    await wrapper.setProps({ value: 10 })

    expect(wrapper.findAll('.roll__cell--moved')).toHaveLength(0)
    expect(wrapper.text()).toBe('10')
  })
})
