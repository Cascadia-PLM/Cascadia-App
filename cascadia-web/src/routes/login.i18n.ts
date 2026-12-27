// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    logoAlt: 'Cascadia PLM',
    subtitle: 'Sign in to your account',
    username: 'Username',
    usernamePlaceholder: 'Enter your username',
    password: 'Password',
    passwordPlaceholder: 'Enter your password',
    signingIn: 'Signing in...',
    signIn: 'Sign in',
    orContinueWith: 'Or continue with',
    signInWithGoogle: 'Sign in with Google',
    signInWithGitHub: 'Sign in with GitHub',
    loginFailed: 'Login failed',
    genericError: 'An error occurred. Please try again.',
    oauthMissingParams: 'OAuth callback missing required parameters.',
    oauthInvalidState: 'OAuth state validation failed. Please try again.',
    oauthGithubError: 'Failed to communicate with GitHub.',
    oauthGoogleError: 'Failed to communicate with Google.',
    oauthNoEmail: 'Your GitHub account must have a verified email address.',
    oauthEmailUnverified:
      'Your email address is not verified with the provider.',
    oauthWrongDomain:
      'That account is not part of an organisation permitted to sign in here. Use your work Google account.',
    oauthAccountInactive:
      'Your account has been deactivated. Contact an administrator.',
    oauthNoAccount:
      'There is no account for that email address here. Ask an administrator to create one, then sign in again.',
    oauthFailed: 'OAuth authentication failed. Please try again.',
  },
  'zh-CN': {
    logoAlt: 'Cascadia PLM',
    subtitle: '登录你的账户',
    username: '用户名',
    usernamePlaceholder: '输入用户名',
    password: '密码',
    passwordPlaceholder: '输入密码',
    signingIn: '登录中...',
    signIn: '登录',
    orContinueWith: '或使用以下方式继续',
    signInWithGoogle: '使用 Google 登录',
    signInWithGitHub: '使用 GitHub 登录',
    loginFailed: '登录失败',
    genericError: '发生错误，请重试。',
    oauthMissingParams: 'OAuth 回调缺少必需参数。',
    oauthInvalidState: 'OAuth 状态校验失败，请重试。',
    oauthGithubError: '与 GitHub 通信失败。',
    oauthGoogleError: '与 Google 通信失败。',
    oauthNoEmail: '你的 GitHub 账户必须有一个已验证的邮箱地址。',
    oauthEmailUnverified: '你的邮箱地址尚未在提供商处验证。',
    oauthWrongDomain:
      '该账户不属于允许在此登录的组织。请使用你的工作 Google 账户。',
    oauthAccountInactive: '你的账户已被停用，请联系管理员。',
    oauthNoAccount: '该邮箱地址在此没有对应账户。请让管理员创建账户后再登录。',
    oauthFailed: 'OAuth 认证失败，请重试。',
  },
} as const

export type LoginMessageKey = keyof typeof messages.en

export const login_i18n_namespace = bundle('routes.login', messages)

declare global {
  interface I18nResources {
    'routes.login': typeof messages.en
  }
}
