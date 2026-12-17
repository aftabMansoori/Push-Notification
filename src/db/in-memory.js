function createStore() {
  return {
    users: [
      { id: 101, name: 'Rahul', email: 'rahul@test.com', phone: '9876543210' },
      { id: 102, name: 'Amit', email: 'amit@test.com', phone: '9876543211' },
    ],
    orders: [
      { id: 'ORD1001', userId: 101 },
      { id: 'ORD1002', userId: 102 },
    ],
    notifications: [],
  };
}

module.exports = { createStore };
