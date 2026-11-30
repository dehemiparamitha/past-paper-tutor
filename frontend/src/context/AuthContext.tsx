import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import type { UserProfile, OnboardingData } from '../types/api'
import {
  fetchCurrentUserProfile,
  loginWithGoogle as apiLoginWithGoogle,
  loginWithEmail as apiLoginWithEmail,
  registerWithEmail as apiRegisterWithEmail,
  logoutUser as apiLogoutUser,
  submitOnboarding as apiSubmitOnboarding,
  getAccessToken,
} from '../services/api'

interface AuthContextType {
  user: UserProfile | null
  isAuthenticated: boolean
  isAdmin: boolean
  isLoading: boolean
  needsOnboarding: boolean
  isAuthModalOpen: boolean
  openAuthModal: () => void
  closeAuthModal: () => void
  loginWithGoogle: (idToken: string, grade?: number, targetExam?: string) => Promise<UserProfile>
  loginWithEmail: (email: string, pass: string) => Promise<UserProfile>
  registerWithEmail: (params: {
    email: string
    password: string
    full_name?: string
    grade?: number
    target_exam?: string
  }) => Promise<UserProfile>
  completeOnboarding: (data: OnboardingData) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false)

  // Check existing session on boot
  useEffect(() => {
    async function initAuth() {
      const token = getAccessToken()
      if (token) {
        const profile = await fetchCurrentUserProfile()
        if (profile) {
          setUser(profile)
        }
      }
      setIsLoading(false)
    }
    void initAuth()
  }, [])

  const loginWithGoogle = async (idToken: string, grade?: number, targetExam?: string): Promise<UserProfile> => {
    setIsLoading(true)
    try {
      const authRes = await apiLoginWithGoogle(idToken, grade, targetExam)
      setUser(authRes.user)
      setIsAuthModalOpen(false)
      return authRes.user
    } finally {
      setIsLoading(false)
    }
  }

  const loginWithEmail = async (email: string, pass: string): Promise<UserProfile> => {
    setIsLoading(true)
    try {
      const authRes = await apiLoginWithEmail(email, pass)
      setUser(authRes.user)
      setIsAuthModalOpen(false)
      return authRes.user
    } finally {
      setIsLoading(false)
    }
  }

  const registerWithEmail = async (params: {
    email: string
    password: string
    full_name?: string
    grade?: number
    target_exam?: string
  }): Promise<UserProfile> => {
    setIsLoading(true)
    try {
      const authRes = await apiRegisterWithEmail(params)
      setUser(authRes.user)
      setIsAuthModalOpen(false)
      return authRes.user
    } finally {
      setIsLoading(false)
    }
  }

  const completeOnboarding = async (data: OnboardingData) => {
    const updated = await apiSubmitOnboarding({ ...data, onboarding_completed: true })
    setUser(updated)
  }

  const logout = async () => {
    await apiLogoutUser()
    setUser(null)
  }

  const openAuthModal = () => setIsAuthModalOpen(true)
  const closeAuthModal = () => setIsAuthModalOpen(false)

  // A new student needs onboarding if they are logged in but haven't completed it (admins bypass onboarding)
  const needsOnboarding = !!user && !user.is_admin && !user.onboarding_completed

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isAdmin: !!user?.is_admin,
        isLoading,
        needsOnboarding,
        isAuthModalOpen,
        openAuthModal,
        closeAuthModal,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        completeOnboarding,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
