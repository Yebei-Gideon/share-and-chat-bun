<!-- app/layouts/default.vue -->
<script setup lang="ts">
import type { RadioGroupItem } from '@nuxt/ui'
import type { SavedRoom, User } from '~/types/chat'
import { formatBytes } from '~/utils/file'
import {
  clearAllVaultData,
  getOrCreateUserProfile,
  getSavedRooms,
  getStorageUsage,
  updateUserProfile,
  upsertSavedRoom
} from '~/utils/storage'

const router = useRouter()
const toast = useToast()

const currentUser = useState<User>('p2p_user', () => getOrCreateUserProfile())
const savedRooms = useState<SavedRoom[]>('p2p_rooms', () => getSavedRooms())
const vaultStats = useState('p2p_vault_stats', () => ({ usedBytes: 0, quotaBytes: 0 }))

const isCreateModalOpen = ref(false)
const isVaultModalOpen = ref(false)
const isProfileModalOpen = ref(false)

const createRoomState = reactive({
  name: '',
  accessMode: 'approval' as 'approval' | 'open'
})

const profileState = reactive({
  username: ''
})

const accessModeOptions: RadioGroupItem[] = [
  {
    label: 'Approval Required',
    value: 'approval',
    description: 'People wait until you approve them.'
  },
  {
    label: 'Open Link',
    value: 'open',
    description: 'Anyone with the link joins directly.'
  }
]

async function refreshVaultStats() {
  vaultStats.value = await getStorageUsage()
}

onMounted(async () => {
  currentUser.value = getOrCreateUserProfile()
  savedRooms.value = getSavedRooms()
  await refreshVaultStats()
})

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')
}

function handleCreateChannel() {
  const slug = sanitizeSlug(createRoomState.name)
  if (!slug)
    return

  savedRooms.value = upsertSavedRoom({
    id: slug,
    name: slug,
    role: 'host',
    accessMode: createRoomState.accessMode,
    joinedAt: Date.now()
  })

  isCreateModalOpen.value = false
  createRoomState.name = ''
  router.push(`/room/${slug}?host=1&mode=${createRoomState.accessMode}`)
}

async function openVaultModal() {
  await refreshVaultStats()
  isVaultModalOpen.value = true
}

async function handleClearVault() {
  await clearAllVaultData()
  await refreshVaultStats()
  toast.add({
    title: 'Local storage cleared',
    description: 'All cached messages and files have been removed.',
    icon: 'i-heroicons-trash',
    color: 'success'
  })
}

function openProfileModal() {
  profileState.username = currentUser.value.username
  isProfileModalOpen.value = true
}

function handleSaveProfile() {
  const cleanName = profileState.username.trim()
  if (!cleanName)
    return

  currentUser.value = updateUserProfile({ username: cleanName })
  isProfileModalOpen.value = false
  toast.add({
    title: 'Display name updated',
    description: `You are now shown as ${currentUser.value.username}`,
    icon: 'i-heroicons-check-circle',
    color: 'success'
  })
}
</script>

<template>
  <div class="min-h-screen flex flex-col bg-default text-default selection:bg-primary selection:text-white">
    <ULink
      to="#main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-white focus:font-bold focus:text-xs"
    >
      Skip to main content
    </ULink>

    <header class="sticky top-0 z-30 border-b border-default bg-default/95 backdrop-blur-xs">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <ULink
          to="/"
          class="flex items-center gap-3 min-w-0"
          aria-label="CipherShare Home"
        >
          <div class="w-9 h-9 rounded-none bg-primary text-white flex items-center justify-center flex-shrink-0">
            <UIcon
              name="i-heroicons-shield-check"
              class="w-5 h-5"
            />
          </div>
          <div class="min-w-0 text-left">
            <p class="font-bold text-sm text-highlighted tracking-tight uppercase truncate">
              CipherShare
            </p>
            <p class="text-[11px] font-mono text-muted truncate">
              DIRECT FILE &amp; CHAT
            </p>
          </div>
        </ULink>

        <nav
          aria-label="Workspace controls"
          class="flex items-center gap-1.5 sm:gap-2"
        >
          <UButton
            icon="i-heroicons-plus"
            color="primary"
            variant="solid"
            size="sm"
            class="rounded-none font-semibold"
            @click="isCreateModalOpen = true"
          >
            <span class="hidden sm:inline">New Room</span>
          </UButton>

          <UButton
            icon="i-heroicons-circle-stack"
            color="neutral"
            variant="outline"
            size="sm"
            class="rounded-none"
            aria-label="Manage browser storage"
            @click="openVaultModal"
          >
            <span class="hidden lg:inline font-mono text-xs">
              {{ formatBytes(vaultStats.usedBytes) }}
            </span>
          </UButton>

          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            class="rounded-none"
            aria-label="Edit display name"
            @click="openProfileModal"
          >
            <template #leading>
              <UAvatar
                :src="currentUser.avatarUrl"
                :alt="currentUser.username"
                size="3xs"
                class="rounded-none"
              />
            </template>
            <span class="hidden md:inline max-w-28 truncate font-medium">
              {{ currentUser.username }}
            </span>
          </UButton>

          <UColorModeButton
            class="rounded-none"
            aria-label="Toggle color theme"
          />
        </nav>
      </div>
    </header>

    <main
      id="main-content"
      class="flex-1"
    >
      <slot />
    </main>

    <footer class="border-t border-default bg-elevated/40">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted font-mono">
        <span>DIRECT BROWSER-TO-BROWSER • NO CLOUD STORAGE</span>
        <span>END-TO-END ENCRYPTED</span>
      </div>
    </footer>

    <!-- Create Room Modal -->
    <UModal
      v-model:open="isCreateModalOpen"
      title="Create Private Room"
      description="Create an encrypted room where you control who can join."
      :ui="{ content: 'rounded-none' }"
    >
      <template #body>
        <UForm
          :state="createRoomState"
          class="space-y-4"
          @submit="handleCreateChannel"
        >
          <UFormField
            label="Room Name"
            name="name"
            required
          >
            <UInput
              v-model="createRoomState.name"
              placeholder="e.g. design-handoff"
              icon="i-heroicons-hashtag"
              class="w-full"
              :ui="{ base: 'rounded-none' }"
              autofocus
            />
          </UFormField>

          <UFormField
            label="Entry Policy"
            name="accessMode"
          >
            <URadioGroup
              v-model="createRoomState.accessMode"
              :items="accessModeOptions"
              variant="card"
              orientation="horizontal"
              :ui="{ item: 'rounded-none' }"
            />
          </UFormField>

          <div class="flex justify-end gap-2 pt-2">
            <UButton
              color="neutral"
              variant="ghost"
              class="rounded-none"
              @click="isCreateModalOpen = false"
            >
              Cancel
            </UButton>
            <UButton
              type="submit"
              color="primary"
              class="rounded-none"
              :disabled="!createRoomState.name.trim()"
            >
              Create Room
            </UButton>
          </div>
        </UForm>
      </template>
    </UModal>

    <!-- Browser Storage Modal -->
    <UModal
      v-model:open="isVaultModalOpen"
      title="Browser Storage"
      description="All files and messages are saved locally in this browser."
      :ui="{ content: 'rounded-none' }"
    >
      <template #body>
        <div class="space-y-4">
          <div class="p-4 rounded-none border border-default bg-elevated">
            <div class="flex items-center justify-between text-xs mb-1.5">
              <span class="text-muted uppercase tracking-wider font-mono">Storage Used</span>
              <span class="font-bold font-mono text-highlighted">{{ formatBytes(vaultStats.usedBytes) }}</span>
            </div>
            <p class="text-[11px] text-muted font-mono">
              Browser quota: {{ formatBytes(vaultStats.quotaBytes) }}
            </p>
          </div>

          <div class="flex justify-between items-center">
            <UButton
              color="error"
              variant="soft"
              icon="i-heroicons-trash"
              class="rounded-none"
              @click="handleClearVault"
            >
              Clear Local Data
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              class="rounded-none"
              @click="isVaultModalOpen = false"
            >
              Close
            </UButton>
          </div>
        </div>
      </template>
    </UModal>

    <!-- Edit Profile Modal -->
    <UModal
      v-model:open="isProfileModalOpen"
      title="Display Name"
      description="Saved locally in this browser."
      :ui="{ content: 'rounded-none' }"
    >
      <template #body>
        <UForm
          :state="profileState"
          class="space-y-4"
          @submit="handleSaveProfile"
        >
          <UFormField
            label="Display Name"
            name="username"
            required
          >
            <UInput
              v-model="profileState.username"
              icon="i-heroicons-user"
              class="w-full"
              :ui="{ base: 'rounded-none' }"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              class="rounded-none"
              @click="isProfileModalOpen = false"
            >
              Cancel
            </UButton>
            <UButton
              type="submit"
              color="primary"
              class="rounded-none"
            >
              Save
            </UButton>
          </div>
        </UForm>
      </template>
    </UModal>
  </div>
</template>
