import { useState, useRef, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import type { Message, Chat } from '../types'
import { streamChat } from '../api'

const STORAGE_KEY = 'chat_sessions'
const USER_KEY = 'user_info'

interface User {
  id: string
  username: string
  avatar?: string
}

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2)
}

function getFirstMessageTitle(messages: Message[]): string {
  if (messages.length === 0) return '新对话'
  const firstUserMsg = messages.find(m => m.role === 'user')
  if (!firstUserMsg) return '新对话'
  return firstUserMsg.content.slice(0, 20) + (firstUserMsg.content.length > 20 ? '...' : '')
}

export function ChatInterface() {
  const [chats, setChats] = useState<Chat[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) {
      return JSON.parse(saved)
    }
    return []
  })
  const [currentChatId, setCurrentChatId] = useState<string | null>(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) {
      const parsed: Chat[] = JSON.parse(saved)
      return parsed.length > 0 ? parsed[0].id : null
    }
    return null
  })
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [streamingContent, setStreamingContent] = useState('')
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [editingChatId, setEditingChatId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  
  // User auth state
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem(USER_KEY)
    return saved ? JSON.parse(saved) : null
  })
  const [showLoginModal, setShowLoginModal] = useState(false)
  const [showRegisterModal, setShowRegisterModal] = useState(false)
  const [loginForm, setLoginForm] = useState({ username: '', password: '' })
  const [registerForm, setRegisterForm] = useState({ username: '', password: '', confirmPassword: '' })
  const [authError, setAuthError] = useState('')
  
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const editInputRef = useRef<HTMLInputElement>(null)

  const currentChat = chats.find(c => c.id === currentChatId)
  const messages = currentChat?.messages || []

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats))
  }, [chats])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingContent])

  const createNewChat = () => {
    const newChat: Chat = {
      id: generateId(),
      title: '新对话',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    setChats(prev => [newChat, ...prev])
    setCurrentChatId(newChat.id)
    inputRef.current?.focus()
  }

  const deleteChat = (chatId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (confirm('确定要删除这个对话吗？')) {
      setChats(prev => prev.filter(c => c.id !== chatId))
      if (currentChatId === chatId) {
        const remaining = chats.filter(c => c.id !== chatId)
        setCurrentChatId(remaining.length > 0 ? remaining[0].id : null)
      }
    }
  }

  const updateChatMessages = (chatId: string, newMessages: Message[]) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          messages: newMessages,
          title: chat.title === '新对话' ? getFirstMessageTitle(newMessages) : chat.title,
          updatedAt: Date.now(),
        }
      }
      return chat
    }))
  }

  const startEditTitle = (chat: Chat, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditingChatId(chat.id)
    setEditingTitle(chat.title)
    setTimeout(() => editInputRef.current?.focus(), 0)
  }

  const saveTitle = () => {
    if (!editingChatId || !editingTitle.trim()) return
    setChats(prev => prev.map(chat => {
      if (chat.id === editingChatId) {
        return { ...chat, title: editingTitle.trim(), updatedAt: Date.now() }
      }
      return chat
    }))
    setEditingChatId(null)
    setEditingTitle('')
  }

  const cancelEdit = () => {
    setEditingChatId(null)
    setEditingTitle('')
  }

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      saveTitle()
    } else if (e.key === 'Escape') {
      cancelEdit()
    }
  }

  const handleSend = async () => {
    if (!input.trim() || isLoading) return
    if (!currentChatId) {
      createNewChat()
      return
    }

    const userMessage: Message = {
      role: 'user',
      content: input.trim(),
      timestamp: Date.now(),
    }

    const newMessages = [...messages, userMessage]
    updateChatMessages(currentChatId, newMessages)
    setInput('')
    setIsLoading(true)
    setStreamingContent('')

    try {
      let fullContent = ''

      for await (const chunk of streamChat(newMessages)) {
        fullContent += chunk
        setStreamingContent(fullContent)
      }

      const assistantMessage: Message = {
        role: 'assistant',
        content: fullContent,
        timestamp: Date.now(),
      }

      updateChatMessages(currentChatId, [...newMessages, assistantMessage])
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '发送失败，请重试'
      const assistantMessage: Message = {
        role: 'assistant',
        content: `❌ ${errorMessage}`,
        timestamp: Date.now(),
      }
      updateChatMessages(currentChatId, [...newMessages, assistantMessage])
    } finally {
      setIsLoading(false)
      setStreamingContent('')
      inputRef.current?.focus()
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp)
    return date.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp)
    const today = new Date()
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)

    if (date.toDateString() === today.toDateString()) {
      return '今天'
    } else if (date.toDateString() === yesterday.toDateString()) {
      return '昨天'
    } else {
      return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
    }
  }

  const handleCopy = async (content: string, index: number) => {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedId(index)
      setTimeout(() => setCopiedId(null), 2000)
    } catch {
      // 复制失败静默处理
    }
  }

  // Auth functions
  const handleLogin = () => {
    if (!loginForm.username.trim() || !loginForm.password) {
      setAuthError('请输入用户名和密码')
      return
    }
    // Simulate login - in real app, this would call an API
    const newUser: User = {
      id: generateId(),
      username: loginForm.username,
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${loginForm.username}`,
    }
    setUser(newUser)
    localStorage.setItem(USER_KEY, JSON.stringify(newUser))
    setShowLoginModal(false)
    setLoginForm({ username: '', password: '' })
    setAuthError('')
  }

  const handleRegister = () => {
    if (!registerForm.username.trim() || !registerForm.password) {
      setAuthError('请输入用户名和密码')
      return
    }
    if (registerForm.password !== registerForm.confirmPassword) {
      setAuthError('两次输入的密码不一致')
      return
    }
    // Simulate register - in real app, this would call an API
    const newUser: User = {
      id: generateId(),
      username: registerForm.username,
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${registerForm.username}`,
    }
    setUser(newUser)
    localStorage.setItem(USER_KEY, JSON.stringify(newUser))
    setShowRegisterModal(false)
    setRegisterForm({ username: '', password: '', confirmPassword: '' })
    setAuthError('')
  }

  const handleLogout = () => {
    setUser(null)
    localStorage.removeItem(USER_KEY)
  }

  const getAvatarUrl = (username: string) => {
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}&backgroundColor=b6e3f4`
  }

  return (
    <div className="flex h-screen bg-[#f5f5f5]">
      {/* Auth Modals */}
      {(showLoginModal || showRegisterModal) && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50" onClick={() => {
          setShowLoginModal(false)
          setShowRegisterModal(false)
          setAuthError('')
        }}>
          <div className="bg-white rounded-lg p-6 w-80 max-w-[90vw] relative" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => {
                setShowLoginModal(false)
                setShowRegisterModal(false)
                setAuthError('')
              }}
              className="absolute top-3 right-3 text-gray-400 hover:text-gray-600 p-1"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
            <h2 className="text-xl font-bold mb-4">
              {showLoginModal ? '登录' : '注册'}
            </h2>
            {authError && (
              <div className="mb-3 p-2 bg-red-100 text-red-700 rounded text-sm">
                {authError}
              </div>
            )}
            {showLoginModal ? (
              <>
                <input
                  type="text"
                  placeholder="用户名"
                  value={loginForm.username}
                  onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                  className="w-full px-3 py-2 border rounded mb-3 outline-none focus:ring-2 focus:ring-[#07c160]"
                />
                <input
                  type="password"
                  placeholder="密码"
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                  className="w-full px-3 py-2 border rounded mb-4 outline-none focus:ring-2 focus:ring-[#07c160]"
                />
                <button
                  onClick={handleLogin}
                  className="w-full py-2 bg-[#07c160] text-white rounded hover:bg-[#06ad56] transition-colors"
                >
                  登录
                </button>
                <div className="mt-3 text-center text-sm text-gray-500">
                  还没有账号？
                  <button
                    onClick={() => {
                      setShowLoginModal(false)
                      setShowRegisterModal(true)
                      setAuthError('')
                    }}
                    className="text-[#07c160] hover:underline ml-1"
                  >
                    立即注册
                  </button>
                </div>
              </>
            ) : (
              <>
                <input
                  type="text"
                  placeholder="用户名"
                  value={registerForm.username}
                  onChange={(e) => setRegisterForm({ ...registerForm, username: e.target.value })}
                  className="w-full px-3 py-2 border rounded mb-3 outline-none focus:ring-2 focus:ring-[#07c160]"
                />
                <input
                  type="password"
                  placeholder="密码"
                  value={registerForm.password}
                  onChange={(e) => setRegisterForm({ ...registerForm, password: e.target.value })}
                  className="w-full px-3 py-2 border rounded mb-3 outline-none focus:ring-2 focus:ring-[#07c160]"
                />
                <input
                  type="password"
                  placeholder="确认密码"
                  value={registerForm.confirmPassword}
                  onChange={(e) => setRegisterForm({ ...registerForm, confirmPassword: e.target.value })}
                  className="w-full px-3 py-2 border rounded mb-4 outline-none focus:ring-2 focus:ring-[#07c160]"
                />
                <button
                  onClick={handleRegister}
                  className="w-full py-2 bg-[#07c160] text-white rounded hover:bg-[#06ad56] transition-colors"
                >
                  注册
                </button>
                <div className="mt-3 text-center text-sm text-gray-500">
                  已有账号？
                  <button
                    onClick={() => {
                      setShowRegisterModal(false)
                      setShowLoginModal(true)
                      setAuthError('')
                    }}
                    className="text-[#07c160] hover:underline ml-1"
                  >
                    立即登录
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Sidebar */}
      <div className={`${sidebarOpen ? 'w-64' : 'w-0'} bg-[#2e2e2e] text-white transition-all duration-300 overflow-hidden flex flex-col`}>
        {/* New Chat Button */}
        <div className="p-4 border-b border-gray-700">
          <button
            onClick={createNewChat}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#07c160] hover:bg-[#06ad56] rounded-lg transition-colors font-medium"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            新建对话
          </button>
        </div>

        {/* Chat List */}
        <div className="flex-1 overflow-y-auto">
          {chats.length === 0 ? (
            <div className="p-4 text-center text-gray-400 text-sm">
              还没有对话<br />点击上方按钮开始
            </div>
          ) : (
            <div className="p-2 space-y-1">
              {chats.map(chat => (
                <div
                  key={chat.id}
                  onClick={() => setCurrentChatId(chat.id)}
                  className={`group flex items-center justify-between p-3 rounded-lg cursor-pointer transition-colors ${
                    currentChatId === chat.id
                      ? 'bg-[#07c160] text-white'
                      : 'hover:bg-gray-700 text-gray-200'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    {editingChatId === chat.id ? (
                      <input
                        ref={editInputRef}
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={handleEditKeyDown}
                        onBlur={saveTitle}
                        className="w-full px-2 py-1 text-sm bg-white text-gray-900 rounded outline-none focus:ring-2 focus:ring-[#07c160]"
                      />
                    ) : (
                      <div className="font-medium text-sm truncate">{chat.title}</div>
                    )}
                    <div className={`text-xs mt-0.5 ${currentChatId === chat.id ? 'text-green-100' : 'text-gray-400'}`}>
                      {formatDate(chat.updatedAt)} · {chat.messages.length} 条消息
                    </div>
                  </div>
                  {editingChatId !== chat.id && (
                    <div className="flex items-center">
                      <button
                        onClick={(e) => startEditTitle(chat, e)}
                        className={`opacity-0 group-hover:opacity-100 p-1.5 rounded transition-all mr-1 ${
                          currentChatId === chat.id
                            ? 'hover:bg-green-600 text-white'
                            : 'hover:bg-gray-600 text-gray-400'
                        }`}
                        title="编辑标题"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                        </svg>
                      </button>
                      <button
                        onClick={(e) => deleteChat(chat.id, e)}
                        className={`opacity-0 group-hover:opacity-100 p-1.5 rounded transition-all ${
                          currentChatId === chat.id
                            ? 'hover:bg-green-600 text-white'
                            : 'hover:bg-gray-600 text-gray-400'
                        }`}
                        title="删除对话"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#2e2e2e] text-white shadow-md">
          {/* Left: System Name */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-1.5 hover:bg-gray-700 rounded-lg transition-colors"
              title={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {sidebarOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
            <div>
              <div className="text-lg font-bold text-[#07c160]">粉笔灰AI聊天助手</div>
              <div className="text-xs text-gray-400 truncate max-w-[200px]">
                {currentChat?.title || '未选择对话'}
              </div>
            </div>
          </div>

          {/* Right: User Avatar / Login Button */}
          <div className="flex items-center gap-3">
            {currentChat && (
              <button
                onClick={() => {
                  if (confirm('确定要清空当前对话吗？')) {
                    updateChatMessages(currentChatId!, [])
                  }
                }}
                className="text-sm px-3 py-1.5 rounded bg-red-500 hover:bg-red-600 transition-colors"
              >
                清空当前
              </button>
            )}
            
            {user ? (
              <div className="flex items-center gap-2">
                <img
                  src={user.avatar || getAvatarUrl(user.username)}
                  alt={user.username}
                  className="w-8 h-8 rounded-full bg-gray-600"
                />
                <div className="hidden sm:block">
                  <div className="text-sm font-medium">{user.username}</div>
                  <button
                    onClick={handleLogout}
                    className="text-xs text-gray-400 hover:text-white transition-colors"
                  >
                    退出
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowLoginModal(true)}
                  className="text-sm px-3 py-1.5 rounded bg-[#07c160] hover:bg-[#06ad56] transition-colors"
                >
                  登录
                </button>
                <button
                  onClick={() => setShowRegisterModal(true)}
                  className="text-sm px-3 py-1.5 rounded bg-gray-600 hover:bg-gray-500 transition-colors"
                >
                  注册
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!currentChat || messages.length === 0 ? (
            <div className="text-center text-gray-400 mt-20">
              <p className="text-lg">{currentChat ? '开始你的对话吧' : '选择一个对话或创建新对话'}</p>
              <p className="text-sm mt-2">{currentChat ? '在下方输入框输入问题，按 Enter 发送' : '点击左侧"新建对话"按钮开始'}</p>
            </div>
          ) : (
            <>
              {messages.map((msg, index) => (
                <div
                  key={index}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[70%] px-4 py-3 rounded-2xl ${
                      msg.role === 'user'
                        ? 'bg-[#95ec69] text-black rounded-br-md'
                        : 'bg-white text-black rounded-bl-md shadow-sm'
                    }`}
                  >
                    {msg.role === 'assistant' ? (
                      <div className="prose prose-sm max-w-none">
                        <ReactMarkdown
                          components={{
                            code({ className, children }) {
                              const match = /language-(\w+)/.exec(className || '')
                              return match ? (
                                <SyntaxHighlighter
                                  style={oneDark as any}
                                  language={match[1]}
                                  PreTag="div"
                                >
                                  {String(children).replace(/\n$/, '')}
                                </SyntaxHighlighter>
                              ) : (
                                <code className="bg-gray-100 px-1.5 py-0.5 rounded text-sm">
                                  {children}
                                </code>
                              )
                            },
                          }}
                        >
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    )}
                    <div className="flex items-center justify-between mt-1">
                      {msg.role === 'assistant' && (
                        <button
                          onClick={() => handleCopy(msg.content, index)}
                          className="text-xs text-gray-400 hover:text-gray-600 transition-colors flex items-center gap-1"
                        >
                          {copiedId === index ? (
                            <>
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                              </svg>
                              已复制
                            </>
                          ) : (
                            <>
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                              </svg>
                              复制
                            </>
                          )}
                        </button>
                      )}
                      <span className={`text-xs text-gray-500 ${msg.role === 'user' ? 'block text-right w-full' : ''}`}>
                        {formatTime(msg.timestamp)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}

              {isLoading && streamingContent && (
                <div className="flex justify-start">
                  <div className="max-w-[70%] px-4 py-3 rounded-2xl bg-white rounded-bl-md shadow-sm">
                    <div className="prose prose-sm max-w-none">
                      <ReactMarkdown
                        components={{
                          code({ className, children }) {
                            const match = /language-(\w+)/.exec(className || '')
                            return match ? (
                              <SyntaxHighlighter
                                style={oneDark as any}
                                language={match[1]}
                                PreTag="div"
                              >
                                {String(children).replace(/\n$/, '')}
                              </SyntaxHighlighter>
                            ) : (
                              <code className="bg-gray-100 px-1.5 py-0.5 rounded text-sm">
                                {children}
                              </code>
                            )
                          },
                        }}
                      >
                        {streamingContent}
                      </ReactMarkdown>
                    </div>
                    <span className="text-xs text-gray-400 mt-1 block text-right">思考中...</span>
                  </div>
                </div>
              )}

              {isLoading && !streamingContent && (
                <div className="flex justify-start">
                  <div className="px-4 py-3 rounded-2xl bg-white rounded-bl-md shadow-sm">
                    <div className="flex space-x-1">
                      <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></span>
                      <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></span>
                      <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="bg-[#f5f5f5] px-4 py-3 border-t border-gray-300">
          <div className="flex items-end space-x-3 bg-white rounded-lg px-3 py-2 shadow-sm">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={currentChat ? "输入消息..." : "请先创建或选择一个对话"}
              disabled={isLoading || !currentChat}
              rows={1}
              className="flex-1 resize-none outline-none text-base py-2 max-h-32"
              style={{ minHeight: '24px' }}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || isLoading || !currentChat}
              className={`px-5 py-2 rounded-lg font-medium transition-colors ${
                input.trim() && !isLoading && currentChat
                  ? 'bg-[#07c160] text-white hover:bg-[#06ad56]'
                  : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
            >
              发送
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
