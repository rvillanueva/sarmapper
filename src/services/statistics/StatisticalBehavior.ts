const distanceNames = ['25%', '50%', '75%', '95%'];

export interface BehaviorData {
  _id: string;
  n: number;
  hierarchy: string[];
  distances: number[];
}

export default class Behavior {
  _id: string;
  n: number;
  hierarchy: string[];
  distances: number[];

  constructor(data: BehaviorData) {
    this._id = data._id;
    this.n = data.n;
    this.hierarchy = data.hierarchy;
    this.distances = data.distances;
  }
  getName() {
    return `${this._id}`;
  }
  getDistanceProbabilities() {
    return this.distances.map((distance, d) => ({ label: distanceNames[d], value: distance }));
  }
  toJSON() {
    return Object.assign({}, this);
  }
}
