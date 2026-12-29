import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
  index('./routes/home.tsx'),
  route('demo', './routes/demo.tsx'),
  // Splat, not ":moduleId": ApiPage renders its own nested <Routes> so the
  // sidebar/TOC chrome stays mounted across module navigation.
  route('docs/*', './routes/api.tsx'),
  route('tools', './routes/tools.tsx'),
  route('presets', './routes/presets.tsx'),
  route('server', './routes/server.tsx'),
  route('migration', './routes/migration.tsx'),
  route('migration/reference', './routes/migration-reference.tsx'),
  route('roadmap', './routes/roadmap.tsx'),
  route('changelog', './routes/changelog.tsx'),
  route('articles', './routes/articles.tsx'),
  route('articles/:slug', './routes/article.tsx'),
  route('*', './routes/not-found.tsx'),
] satisfies RouteConfig;
