// tsconfig.spec.json has no `paths` for these two entries of the core package.
declare module '@bloklabs/core/view' {
  export * from '@/types/view';
}

declare module '@bloklabs/core/locales' {
  export * from '@/types/locales';
}
