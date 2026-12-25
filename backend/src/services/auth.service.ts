import bcrypt from 'bcryptjs'
import { AppError } from '../utils/AppError'
import { signAccessToken } from '../utils/jwt'
import { prisma } from '../utils/prisma'
import { sanitizeUser } from '../utils/serializers'
import { logActivityAsync } from './audit.service'

export async function registerUser(input: {
  email: string
  password: string
  fullName: string
  country?: string
  phoneNumber?: string
  whatsappLink?: string
  role?: 'COLLECTOR'
}) {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  })

  if (existing) {
    throw new AppError('Email is already registered', 409, 'EMAIL_ALREADY_EXISTS')
  }

  const passwordHash = await bcrypt.hash(input.password, 10)

  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      country: input.country,
      phoneNumber: input.phoneNumber,
      whatsappLink: input.whatsappLink,
      role: 'COLLECTOR',
      kycStatus: 'NOT_SUBMITTED',
    },
  })

  logActivityAsync({
    actorId: user.id,
    actorRole: user.role,
    actorName: user.fullName,
    action: 'USER_REGISTERED',
    entityType: 'USER',
    entityId: user.id,
    summary: `Collector account registered (${user.email})`,
  })

  const token = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  })

  return {
    user: sanitizeUser(user),
    token,
  }
}

export async function loginUser(input: { email: string; password: string }) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
  })

  if (!user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS')
  }

  const passwordValid = await bcrypt.compare(input.password, user.passwordHash)
  if (!passwordValid) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS')
  }

  const token = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  })

  logActivityAsync({
    actorId: user.id,
    actorRole: user.role,
    actorName: user.fullName,
    action: 'USER_LOGIN',
    entityType: 'USER',
    entityId: user.id,
    summary: `Authenticated session started for ${user.email}`,
  })

  return {
    user: sanitizeUser(user),
    token,
  }
}

export async function getCurrentUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      _count: {
        select: {
          ownedArtworks: true,
          buyerQuotations: true,
          sellerQuotations: true,
        },
      },
    },
  })

  if (!user) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  return sanitizeUser(user)
}
