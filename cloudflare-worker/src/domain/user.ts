// Domain model + repository contract cho người dùng.
export interface User {
  id: string;
  username: string;
  email?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserRepository {
  getByUsername(username: string): Promise<User | null>;
  save(user: User): Promise<void>;
  list(): Promise<User[]>;
}
