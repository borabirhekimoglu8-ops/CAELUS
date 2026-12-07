export interface MapLayerProps<TData = unknown> {
  id: string;
  data?: readonly TData[] | TData[];
  [key: string]: unknown;
}

export class MapLayerDescriptor<TData = unknown> {
  public readonly id: string;
  public readonly layerType: string;
  public readonly props: MapLayerProps<TData>;

  constructor(layerType: string, props: MapLayerProps<TData>) {
    this.layerType = layerType;
    this.id = String(props.id ?? layerType);
    this.props = props;
  }
}

export class PolygonLayer<TData = unknown> extends MapLayerDescriptor<TData> {
  constructor(props: MapLayerProps<TData>) {
    super('PolygonLayer', props);
  }
}

export class PathLayer<TData = unknown> extends MapLayerDescriptor<TData> {
  constructor(props: MapLayerProps<TData>) {
    super('PathLayer', props);
  }
}

export class ScatterplotLayer<TData = unknown> extends MapLayerDescriptor<TData> {
  constructor(props: MapLayerProps<TData>) {
    super('ScatterplotLayer', props);
  }
}

export class HeatmapLayer<TData = unknown> extends MapLayerDescriptor<TData> {
  constructor(props: MapLayerProps<TData>) {
    super('HeatmapLayer', props);
  }
}

export class LineLayer<TData = unknown> extends MapLayerDescriptor<TData> {
  constructor(props: MapLayerProps<TData>) {
    super('LineLayer', props);
  }
}

export class TripsLayer<TData = unknown> extends MapLayerDescriptor<TData> {
  constructor(props: MapLayerProps<TData>) {
    super('TripsLayer', props);
  }
}
