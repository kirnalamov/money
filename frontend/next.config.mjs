/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // public/bonds-history — отдельная статичная страница с проверками на истории (вне интерфейса приложения).
  // Next не отдаёт index.html для папки сам, поэтому короткий адрес /bonds-history ведём на файл.
  async rewrites() {
    return [{ source: "/bonds-history", destination: "/bonds-history/index.html" }];
  },
};

export default nextConfig;
