/** app/app.config.ts */
export default defineAppConfig({
  ui: {
    colors: {
      primary: 'indigo',
      secondary: 'cyan',
      neutral: 'zinc',
    },
    button: {
      defaultVariants: {
        size: 'sm',
      },
      slots: {
        base: 'rounded-xl font-medium transition-all duration-150 cursor-pointer',
      },
    },
    badge: {
      slots: {
        base: 'rounded-lg font-semibold',
      },
    },
    dashboardSidebar: {
      slots: {
        root: 'bg-elevated/50 border-r border-default',
      },
    },
    dashboardNavbar: {
      slots: {
        root: 'bg-default/80 backdrop-blur-md border-b border-default',
      },
    },
  },
});
