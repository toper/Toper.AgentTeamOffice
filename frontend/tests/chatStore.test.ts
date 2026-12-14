import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { ChatMessage } from '../src/api/types'
import { CHAT_CAPACITY, MAX_CHAT_NICK, useChatStore } from '../src/stores/chat'

const msg = (id: number, text = `m${id}`): ChatMessage => ({
  id,
  author: 'Ala',
  color: '#123456',
  guest: false,
  text,
  at: '2026-12-14T10:00:00Z',
})

describe('chat store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('history_replaces_messages', () => {
    const chat = useChatStore()
    chat.add(msg(1))
    chat.applyHistory([msg(5), msg(6)])
    expect(chat.messages.map(m => m.id)).toEqual([5, 6])
  })

  it('add_skips_duplicates_and_keeps_order', () => {
    const chat = useChatStore()
    chat.applyHistory([msg(1), msg(3)])
    chat.add(msg(3))
    chat.add(msg(2))
    chat.add(msg(4))
    expect(chat.messages.map(m => m.id)).toEqual([1, 2, 3, 4])
  })

  it('keeps_at_most_capacity_messages', () => {
    const chat = useChatStore()
    for (let i = 1; i <= CHAT_CAPACITY + 3; i++) chat.add(msg(i))
    expect(chat.messages).toHaveLength(CHAT_CAPACITY)
    expect(chat.messages[0].id).toBe(4)
  })

  it('reset_clears_messages_and_nick_is_cut', () => {
    const chat = useChatStore()
    chat.add(msg(1))
    chat.reset()
    expect(chat.messages).toEqual([])
    chat.setNick('x'.repeat(50))
    expect(chat.nick).toHaveLength(MAX_CHAT_NICK)
  })
})

describe('chat store sync', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('live_message_before_history_is_kept', () => {
    const chat = useChatStore()
    chat.beginSync()
    chat.add(msg(7))
    expect(chat.messages).toEqual([])
    chat.applyHistory([msg(5), msg(6)])
    expect(chat.messages.map(m => m.id)).toEqual([5, 6, 7])
  })

  it('live_message_also_in_history_is_not_doubled', () => {
    const chat = useChatStore()
    chat.beginSync()
    chat.add(msg(6))
    chat.applyHistory([msg(5), msg(6)])
    expect(chat.messages.map(m => m.id)).toEqual([5, 6])
    chat.add(msg(8))
    expect(chat.messages.map(m => m.id)).toEqual([5, 6, 8])
  })
})
