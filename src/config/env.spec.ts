describe('env', () => {
  it('refuse un secret JWT trop court', async () => {
    const saved = { ...process.env };
    process.env.DATABASE_URL = 'postgresql://u:p@localhost/db';
    process.env.JWT_ACCESS_SECRET = 'court';
    const { env } = await import('./env.js?short' as string);
    expect(() => env()).toThrow(/JWT_ACCESS_SECRET/);
    process.env = saved;
  });
});
